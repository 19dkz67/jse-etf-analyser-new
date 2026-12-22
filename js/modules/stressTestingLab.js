/**
 * js/modules/stressTestingLab.js
 * JSE ETF Analyzer — Interactive Advanced Scenario & Stress Testing Laboratory UI
 *
 * Integrates seamlessly with Backtester, Portfolio Builder, Portfolio Intelligence (X-Ray),
 * and Command Centre without mutating user portfolios.
 */

import { state, subscribe } from "../core/state.js";
import { collectDiagnosablePortfolios } from "./portfolioDoctorEngine.js";
import {
    STRESS_LAB_CATEGORIES,
    STRESS_LAB_SCENARIOS,
    BASELINE_SA_CPI_PCT,
    evaluateStressScenario,
    runCustomCombinedScenario,
    compareStressScenarios
} from "./stressTestingLabEngine.js";

export {
    STRESS_LAB_CATEGORIES,
    STRESS_LAB_SCENARIOS,
    BASELINE_SA_CPI_PCT,
    evaluateStressScenario,
    runCustomCombinedScenario,
    compareStressScenarios
};

const labState = {
    containerId: "advanced-stress-lab-container",
    portfolioMode: "existing", // "existing" | "hypothetical"
    selectedPortfolioId: null,
    overrideAllocations: null,
    overridePortfolioName: null,
    hypotheticalAllocations: { STX40: 30, STXWDM: 30, STXGVI: 20, STXPRO: 10, GLD: 10 },
    capitalZar: 500000,
    activeCategory: "rand",
    selectedScenarioId: "zar_dep_10",
    historicalSeverityScale: 1.0,
    customShocks: {
        name: "Custom Combined Shock",
        zarMovePct: -10,
        sarbRateBps: 200,
        cpiRatePct: 8.0,
        saEquityShockPct: -15,
        globalEquityShockPct: -15,
        techShockPct: -10,
        emShockPct: 0,
        goldShockPct: 15,
        pgmCommodityShockPct: -10
    },
    pinnedScenarioIds: ["zar_dep_10", "sarb_hike_200", "global_eq_drop_20", "hist_gfc_2008"],
    pinnedCustomScenarios: []
};

function esc(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function fmtZar(n) {
    const num = Number(n) || 0;
    const sign = num < 0 ? "-" : "";
    return `${sign}R ${Math.abs(Math.round(num)).toLocaleString("en-ZA")}`;
}

function fmtSignedZar(n) {
    const num = Number(n) || 0;
    if (num > 0) return `+R ${Math.round(num).toLocaleString("en-ZA")}`;
    if (num < 0) return `-R ${Math.abs(Math.round(num)).toLocaleString("en-ZA")}`;
    return "R 0";
}

function fmtSignedPct(n, dec = 2) {
    const num = Number(n) || 0;
    return `${num > 0 ? "+" : ""}${num.toFixed(dec)}%`;
}

function provenanceBadge(obsType, label) {
    const isHist = obsType === "HISTORICAL_OBSERVATION";
    const isCust = obsType === "CUSTOM_COMBINED_SIMULATION";
    const style = isHist
        ? "color:#2ec282;background:rgba(46, 194, 130,0.14);border:1px solid rgba(46, 194, 130,0.38);"
        : (isCust
            ? "color:#e2bc69;background:rgba(212, 168, 75,0.14);border:1px solid rgba(212, 168, 75,0.38);"
            : "color:#fbbf24;background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.38);");
    return `<span class="slab-prov-badge" style="${style}">${esc(label)}</span>`;
}

function resolveLabPortfolio(passedAllocations, options = {}) {
    // Check sessionStorage handoff from Builder / X-Ray / Command Centre
    if (typeof sessionStorage !== "undefined") {
        try {
            const raw = sessionStorage.getItem("jse_stress_lab_handoff");
            if (raw) {
                sessionStorage.removeItem("jse_stress_lab_handoff");
                const parsed = JSON.parse(raw);
                if (parsed && parsed.allocations && Object.keys(parsed.allocations).length > 0) {
                    labState.overrideAllocations = parsed.allocations;
                    labState.overridePortfolioName = parsed.portfolioName || "Selected Portfolio";
                    labState.selectedPortfolioId = "__handoff__";
                    labState.portfolioMode = "existing";
                    if (Number(parsed.capitalZar) > 0) labState.capitalZar = Number(parsed.capitalZar);
                }
            }
        } catch (_) {}
    }

    const available = collectDiagnosablePortfolios();

    if (labState.portfolioMode === "hypothetical") {
        return {
            available,
            selectedId: "__hypothetical__",
            allocations: labState.hypotheticalAllocations,
            portfolioName: "Hypothetical Portfolio (Sandbox)"
        };
    }

    const activeGlobal = state && state.activeUserPortfolio;
    if (activeGlobal && activeGlobal.allocations && Object.keys(activeGlobal.allocations).filter(t => Number(activeGlobal.allocations[t]) > 0).length > 0 && !labState.overrideAllocations) {
        return {
            available,
            selectedId: activeGlobal.portfolio_id || activeGlobal.id || "active_global",
            allocations: { ...activeGlobal.allocations },
            portfolioName: activeGlobal.portfolio_name || activeGlobal.name || "Active Portfolio"
        };
    }

    if (labState.selectedPortfolioId === "__handoff__" && labState.overrideAllocations) {
        return {
            available,
            selectedId: "__handoff__",
            allocations: labState.overrideAllocations,
            portfolioName: labState.overridePortfolioName || "Selected Portfolio"
        };
    }

    if (labState.selectedPortfolioId && labState.selectedPortfolioId !== "__passed__") {
        const found = available.find(p => p.id === labState.selectedPortfolioId);
        if (found) {
            return { available, selectedId: found.id, allocations: found.allocations, portfolioName: found.name };
        }
    }

    if (passedAllocations && Object.keys(passedAllocations).filter(t => Number(passedAllocations[t]) > 0).length > 0) {
        return {
            available,
            selectedId: "__passed__",
            allocations: passedAllocations,
            portfolioName: options.portfolioName || "Active Backtester Portfolio"
        };
    }

    const first = available[0] || { id: "default", name: "Core Balanced", allocations: { STX40: 35, STXWDM: 30, STXGVI: 20, GLD: 15 } };
    return { available, selectedId: first.id, allocations: first.allocations, portfolioName: first.name };
}

function getAllCatalogEtfsForSelect() {
    const list = (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0)
        ? window.etfs
        : (state && Array.isArray(state.etfs) ? state.etfs : []);
    return [...list].sort((a, b) => String(a.ticker || "").localeCompare(String(b.ticker || "")));
}

// ─── RENDERER ────────────────────────────────────────────────────────────────

export function renderAdvancedStressTestingLab(containerId = "advanced-stress-lab-container", passedAllocations = null, options = {}) {
    const container = document.getElementById(containerId);
    if (!container) return;
    labState.containerId = containerId;
    if (Number(options.capitalZar) > 0 && !labState._userEditedCapital) {
        labState.capitalZar = Number(options.capitalZar);
    }

    const { available, selectedId, allocations, portfolioName } = resolveLabPortfolio(passedAllocations, options);
    const allEtfsSelect = getAllCatalogEtfsForSelect();

    // Evaluate active scenario
    const result = labState.activeCategory === "custom"
        ? runCustomCombinedScenario(labState.customShocks, allocations, { capitalZar: labState.capitalZar, portfolioName })
        : evaluateStressScenario(labState.selectedScenarioId, allocations, {
            capitalZar: labState.capitalZar,
            severityScale: labState.historicalSeverityScale,
            portfolioName
        });

    // Side-by-side comparison list (pinned standard + pinned custom)
    const comparisonInputs = [
        ...labState.pinnedScenarioIds,
        ...labState.pinnedCustomScenarios
    ];
    const comparison = compareStressScenarios(comparisonInputs, allocations, {
        capitalZar: labState.capitalZar,
        portfolioName
    });

    const catScenarios = STRESS_LAB_SCENARIOS.filter(s => s.category === labState.activeCategory);
    const after = result.afterScenario || { portfolioValueZar: labState.capitalZar, randProfitLoss: 0, percentGainLoss: 0, cpiRatePct: BASELINE_SA_CPI_PCT, realReturnPct: 0, realValueAfterZar: labState.capitalZar };
    const isPositive = after.percentGainLoss >= 0;

    // Hypothetical portfolio editor HTML
    const hypoEntries = Object.entries(labState.hypotheticalAllocations).filter(([, w]) => Number(w) > 0);
    const hypoTotal = hypoEntries.reduce((s, [, w]) => s + Number(w), 0);

    const hypoEditorHtml = labState.portfolioMode === "hypothetical" ? `
        <div class="slab-hypo-builder">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
                <strong style="font-size:12px;color:var(--accent);">Hypothetical Portfolio Constructor (Isolated — Does Not Modify Saved Portfolios)</strong>
                <div style="display:flex;gap:6px;align-items:center;">
                    <span style="font-size:11px;color:${Math.abs(hypoTotal - 100) < 0.5 ? '#2ec282' : '#fbbf24'};font-weight:700;">Total: ${hypoTotal.toFixed(0)}%</span>
                    <button type="button" id="btn-slab-hypo-norm" class="slab-mini-btn">Normalize 100%</button>
                </div>
            </div>
            <div class="slab-hypo-rows">
                ${hypoEntries.map(([t, w]) => `
                    <div class="slab-hypo-chip">
                        <strong>${esc(t)}</strong>
                        <input type="number" class="slab-hypo-weight" data-ticker="${esc(t)}" value="${w}" min="0" max="100" step="5" />%
                        <button type="button" class="slab-hypo-rm" data-ticker="${esc(t)}" title="Remove ETF">&times;</button>
                    </div>
                `).join("")}
                <div style="display:inline-flex;gap:4px;align-items:center;">
                    <select id="slab-hypo-add-select" class="slab-select" style="min-width:170px;padding:4px 8px;">
                        <option value="">+ Add JSE ETF...</option>
                        ${allEtfsSelect.slice(0, 160).map(e => `<option value="${esc(e.ticker)}">${esc(e.ticker)} — ${esc((e.name || "").slice(0, 28))}</option>`).join("")}
                    </select>
                </div>
            </div>
        </div>
    ` : "";

    // Custom Combined Shock controls
    const cs = labState.customShocks;
    const customPanelHtml = labState.activeCategory === "custom" ? `
        <div class="slab-custom-panel">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
                <strong style="font-size:12.5px;color:#d8b4fe;">Combine Multiple Simultaneous Economic Shocks</strong>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button type="button" class="slab-mini-btn" data-custom-preset="stagflation_weak_zar">Preset: Stagflation + Weak ZAR</button>
                    <button type="button" class="slab-mini-btn" data-custom-preset="global_crash_cut">Preset: Global Crash + SARB Cut</button>
                    <button type="button" class="slab-mini-btn" data-custom-preset="commodity_strong_zar">Preset: Commodity Boom + Strong ZAR</button>
                    <button type="button" class="slab-mini-btn" data-custom-preset="reset">Reset 0</button>
                </div>
            </div>
            <div class="slab-sliders-grid">
                ${[
                    { key: "zarMovePct", label: "Rand FX Move (+App / -Dep)", min: -25, max: 25, step: 1, unit: "%" },
                    { key: "sarbRateBps", label: "SARB Repo Rate Change", min: -300, max: 300, step: 25, unit: " bps" },
                    { key: "cpiRatePct", label: "SA Inflation (CPI Rate)", min: 2, max: 12, step: 0.5, unit: "%" },
                    { key: "saEquityShockPct", label: "SA Equity Market Shock", min: -40, max: 25, step: 5, unit: "%" },
                    { key: "globalEquityShockPct", label: "Global Equity Shock", min: -40, max: 25, step: 5, unit: "%" },
                    { key: "techShockPct", label: "Technology Sector Shock", min: -40, max: 25, step: 5, unit: "%" },
                    { key: "goldShockPct", label: "Gold Price Shock", min: -30, max: 30, step: 5, unit: "%" },
                    { key: "pgmCommodityShockPct", label: "Platinum & PGM Commodities", min: -35, max: 35, step: 5, unit: "%" }
                ].map(sl => `
                    <div class="slab-slider-item">
                        <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px;">
                            <span>${sl.label}</span>
                            <strong style="color:var(--accent);">${cs[sl.key] > 0 && sl.key !== "cpiRatePct" ? "+" : ""}${cs[sl.key]}${sl.unit}</strong>
                        </div>
                        <input type="range" class="slab-custom-slider" data-shock-key="${sl.key}" min="${sl.min}" max="${sl.max}" step="${sl.step}" value="${cs[sl.key]}" />
                    </div>
                `).join("")}
            </div>
        </div>
    ` : `
        <div class="slab-scenario-pills">
            ${catScenarios.map(s => `
                <button type="button" class="slab-scen-btn ${labState.selectedScenarioId === s.id ? 'active' : ''}" data-scen-id="${esc(s.id)}">
                    <span>${esc(s.name)}</span>
                    <small>${esc(s.badge)}</small>
                </button>
            `).join("")}
        </div>
        ${labState.activeCategory === "historical" ? `
            <div class="slab-severity-bar">
                <label for="slab-hist-severity">Configurable Historical Crisis Severity Scale: <strong>${Math.round(labState.historicalSeverityScale * 100)}%</strong> (100% = Empirical Crisis Magnitude)</label>
                <input id="slab-hist-severity" type="range" min="0.5" max="1.5" step="0.1" value="${labState.historicalSeverityScale}" />
            </div>
        ` : ""}
    `;

    container.innerHTML = `
        <div class="glass-box slab-shell" id="advanced-stress-testing-lab">
            <!-- Header & Portfolio Source / Hypothetical Mode -->
            <div class="slab-header">
                <div style="display:flex;align-items:center;gap:12px;">
                    <div class="slab-icon-box">
                        <i data-lucide="activity" style="width:20px;height:20px;"></i>
                    </div>
                    <div>
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                            <h3 style="margin:0;font-size:17px;font-weight:800;">Advanced Scenario &amp; Stress Testing Lab</h3>
                            <span class="slab-cat-count">7 Scenario Families</span>
                        </div>
                        <span style="font-size:11.5px;color:var(--text-muted);">
                            Stress-test any existing or hypothetical portfolio across Rand FX, SARB rates, inflation, equity crashes, commodities, historical crises &amp; custom combined shocks.
                        </span>
                    </div>
                </div>

                <div class="slab-top-controls">
                    <div class="slab-mode-toggle">
                        <button type="button" class="slab-mode-btn ${labState.portfolioMode === 'existing' ? 'active' : ''}" data-port-mode="existing">Existing Portfolio</button>
                        <button type="button" class="slab-mode-btn ${labState.portfolioMode === 'hypothetical' ? 'active' : ''}" data-port-mode="hypothetical">Hypothetical Portfolio</button>
                    </div>
                    ${labState.portfolioMode === "existing" ? `
                        <button type="button" id="slab-portfolio-switcher-pill" class="pcs-quick-pill active" style="--pcol:#d4a84b;" title="Click or press Alt+P to switch active portfolio">
                            <span class="pcs-qp-dot" style="background:#d4a84b;"></span>
                            <span class="pcs-qp-name">${esc(portfolioName)}</span>
                            <span style="font-size: 9.5px; opacity: 0.75; margin-left: 2px;">Switch Alt+P</span>
                        </button>
                    ` : ""}
                    <div style="display:inline-flex;align-items:center;gap:5px;">
                        <span style="font-size:10px;font-weight:700;color:var(--text-muted);text-transform:uppercase;">Base ZAR</span>
                        <input id="slab-capital-input" type="number" min="1000" step="25000" value="${Math.round(labState.capitalZar)}" class="slab-input" />
                    </div>
                </div>
            </div>

            ${hypoEditorHtml}

            <!-- 7 Category Tabs -->
            <div class="slab-cat-tabs" role="tablist">
                ${STRESS_LAB_CATEGORIES.map(c => `
                    <button type="button" class="slab-cat-btn ${labState.activeCategory === c.id ? 'active' : ''}" data-cat-id="${c.id}" role="tab">
                        <i data-lucide="${c.icon}" style="width:13px;height:13px;"></i> ${esc(c.label)}
                    </button>
                `).join("")}
            </div>

            <!-- Scenario Selector / Custom Shock Sliders -->
            ${customPanelHtml}

            <!-- Active Stress Scenario Output -->
            ${!result.isEmpty ? `
                <div class="slab-result-banner">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:10px;">
                        <div>
                            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                                ${provenanceBadge(result.provenance.observationType, result.provenance.label)}
                                ${result.period ? `<span class="slab-period-tag">${esc(result.period)}</span>` : ""}
                                <span style="font-size:10.5px;color:var(--text-muted);">Portfolio: <strong>${esc(result.portfolioName)}</strong></span>
                            </div>
                            <h4 style="margin:0;font-size:15.5px;font-weight:800;">${esc(result.scenarioName)}</h4>
                            <p style="margin:4px 0 0 0;font-size:11.5px;color:var(--text-secondary);">${esc(result.description)}</p>
                        </div>
                        <button type="button" id="btn-slab-pin-compare" class="slab-pin-btn">
                            <i data-lucide="pin" style="width:12px;height:12px;"></i> Pin to Side-by-Side Comparison
                        </button>
                    </div>
                    <div class="slab-assumptions-line">
                        <strong>Model Assumptions:</strong> ${esc(result.provenance.assumptions)}
                        ${result.provenance.historicalNotes ? ` &bull; <strong>Historical Note:</strong> ${esc(result.provenance.historicalNotes)}` : ""}
                    </div>
                </div>

                <!-- Core Output KPI Strip vs Unchanged Baseline -->
                <div class="slab-kpi-grid">
                    <div class="slab-kpi">
                        <span>Unchanged Baseline</span>
                        <strong>${fmtZar(result.baseline.portfolioValueZar)}</strong>
                        <small>0.00% (CPI ${result.baseline.cpiRatePct}%)</small>
                    </div>
                    <div class="slab-kpi">
                        <span>Est. Value After Scenario</span>
                        <strong style="color:${isPositive ? '#2ec282' : '#e55661'};">${fmtZar(after.portfolioValueZar)}</strong>
                        <small>vs baseline ${fmtZar(result.baseline.portfolioValueZar)}</small>
                    </div>
                    <div class="slab-kpi">
                        <span>Rand Profit / Loss</span>
                        <strong style="color:${isPositive ? '#2ec282' : '#e55661'};">${fmtSignedZar(after.randProfitLoss)}</strong>
                        <small>Delta vs unchanged baseline</small>
                    </div>
                    <div class="slab-kpi">
                        <span>Percentage Gain / Loss</span>
                        <strong style="color:${isPositive ? '#2ec282' : '#e55661'};">${fmtSignedPct(after.percentGainLoss)}</strong>
                        <small>Nominal scenario move</small>
                    </div>
                    <div class="slab-kpi">
                        <span>Est. Real Return (After ${after.cpiRatePct}% CPI)</span>
                        <strong style="color:${after.realReturnPct >= 0 ? '#2ec282' : '#fbbf24'};">${fmtSignedPct(after.realReturnPct)}</strong>
                        <small>Real value: ${fmtZar(after.realValueAfterZar)}</small>
                    </div>
                </div>

                <!-- Individual ETF Contribution + Asset Class & Risk Attribution -->
                <div class="slab-detail-grid">
                    <div class="slab-card">
                        <div class="slab-card-title">Individual ETF Contribution to Scenario Result</div>
                        <div style="overflow-x:auto;">
                            <table class="slab-table">
                                <thead>
                                    <tr>
                                        <th>ETF</th>
                                        <th class="num">Weight</th>
                                        <th class="num">ETF Move</th>
                                        <th class="num">Port. Contrib</th>
                                        <th class="num">Rand P&amp;L</th>
                                        <th class="num">Post-Shock Value</th>
                                        <th>Primary Driver</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${result.etfContributions.map(e => `
                                        <tr>
                                            <td><strong>${esc(e.ticker)}</strong><div class="slab-sub">${esc(e.assetClass)}</div></td>
                                            <td class="num">${e.weightPct.toFixed(1)}%</td>
                                            <td class="num" style="font-weight:700;color:${e.etfShockPct >= 0 ? '#2ec282' : '#e55661'};">${fmtSignedPct(e.etfShockPct, 1)}</td>
                                            <td class="num" style="font-weight:700;color:${e.portfolioContribPct >= 0 ? '#2ec282' : '#e55661'};">${fmtSignedPct(e.portfolioContribPct, 2)}</td>
                                            <td class="num" style="font-weight:700;color:${e.impactZar >= 0 ? '#2ec282' : '#e55661'};">${fmtSignedZar(e.impactZar)}</td>
                                            <td class="num">${fmtZar(e.valueAfterZar)}</td>
                                            <td><span class="slab-driver-chip">${esc(e.primaryDriver)}</span></td>
                                        </tr>
                                    `).join("")}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    <div style="display:flex;flex-direction:column;gap:12px;">
                        <div class="slab-card">
                            <div class="slab-card-title">Asset-Class Contribution</div>
                            ${result.assetClassContributions.map(a => `
                                <div class="slab-bar-row">
                                    <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:3px;">
                                        <span><strong>${esc(a.assetClass)}</strong> (${a.weightPct}%)</span>
                                        <strong style="color:${a.impactZar >= 0 ? '#2ec282' : '#e55661'};">${fmtSignedPct(a.portfolioContribPct)} (${fmtSignedZar(a.impactZar)})</strong>
                                    </div>
                                    <div class="slab-bar-track">
                                        <div class="slab-bar-fill" style="width:${Math.min(100, a.shareOfAbsImpactPct)}%;background:${a.impactZar >= 0 ? '#2ec282' : '#e55661'};"></div>
                                    </div>
                                </div>
                            `).join("")}
                        </div>

                        <div class="slab-card">
                            <div class="slab-card-title">Multi-Factor Risk Attribution</div>
                            ${result.riskAttribution.length === 0
                                ? `<div class="slab-sub">No active shock factors applied.</div>`
                                : result.riskAttribution.map(r => `
                                    <div class="slab-bar-row">
                                        <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:3px;">
                                            <span><strong>${esc(r.factor)}</strong> (${r.shareOfRiskPct}% share)</span>
                                            <strong style="color:${r.contributionPct >= 0 ? '#2ec282' : '#e55661'};">${fmtSignedPct(r.contributionPct)} (${fmtSignedZar(r.contributionZar)})</strong>
                                        </div>
                                        <div class="slab-bar-track">
                                            <div class="slab-bar-fill" style="width:${Math.min(100, r.shareOfRiskPct)}%;background:${r.contributionPct >= 0 ? '#d4a84b' : '#f59e0b'};"></div>
                                        </div>
                                    </div>
                                `).join("")}
                        </div>
                    </div>
                </div>
            ` : ""}

            <!-- Side-by-Side Scenario Comparison Matrix -->
            <div class="slab-card">
                <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
                    <div class="slab-card-title" style="margin:0;">Side-by-Side Scenario Comparison (vs Unchanged Baseline)</div>
                    <span style="font-size:10.5px;color:var(--text-muted);">
                        ${comparison.worstScenario ? `Worst Stress: <strong style="color:#e55661;">${esc(comparison.worstScenario.scenarioName)} (${fmtSignedPct(comparison.worstScenario.afterScenario.percentGainLoss)})</strong>` : ""}
                    </span>
                </div>
                <div style="overflow-x:auto;">
                    <table class="slab-table">
                        <thead>
                            <tr>
                                <th>Scenario</th>
                                <th>Classification</th>
                                <th class="num">Post-Shock Value</th>
                                <th class="num">Rand P&amp;L</th>
                                <th class="num">Nominal %</th>
                                <th class="num">Real Return</th>
                                <th>Worst Hit ETF</th>
                                <th>Top Risk Driver</th>
                                <th></th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr class="slab-baseline-row">
                                <td><strong>Unchanged Baseline</strong></td>
                                <td><span class="slab-driver-chip">Reference</span></td>
                                <td class="num"><strong>${fmtZar(result.baseline?.portfolioValueZar || labState.capitalZar)}</strong></td>
                                <td class="num">R 0</td>
                                <td class="num">0.00%</td>
                                <td class="num">${fmtSignedPct(result.baseline?.realReturnPct || -4.31)}</td>
                                <td>—</td>
                                <td>CPI ${BASELINE_SA_CPI_PCT}%</td>
                                <td></td>
                            </tr>
                            ${comparison.scenarios.map(s => `
                                <tr>
                                    <td><strong>${esc(s.scenarioName)}</strong></td>
                                    <td><span class="slab-driver-chip">${esc(s.observationLabel)}</span></td>
                                    <td class="num" style="font-weight:700;">${fmtZar(s.portfolioValueAfterZar)}</td>
                                    <td class="num" style="font-weight:700;color:${s.randProfitLoss >= 0 ? '#2ec282' : '#e55661'};">${fmtSignedZar(s.randProfitLoss)}</td>
                                    <td class="num" style="font-weight:800;color:${s.percentGainLoss >= 0 ? '#2ec282' : '#e55661'};">${fmtSignedPct(s.percentGainLoss)}</td>
                                    <td class="num" style="color:${s.realReturnPct >= 0 ? '#2ec282' : '#fbbf24'};">${fmtSignedPct(s.realReturnPct)}</td>
                                    <td>${esc(s.worstEtf)}</td>
                                    <td>${esc(s.primaryRiskDriver)}</td>
                                    <td><button type="button" class="slab-unpin-btn" data-unpin-id="${esc(s.scenarioId)}" title="Remove from comparison">&times;</button></td>
                                </tr>
                            `).join("")}
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- Transparent Disclaimer -->
            <div class="slab-footer-disclaimer">
                <i data-lucide="info" style="width:14px;height:14px;color:#fbbf24;flex-shrink:0;"></i>
                <span>${esc(result.provenance?.disclaimer || "Stress tests distinguish historical crisis observations from hypothetical multi-factor model estimates and do not constitute regulated FAIS financial advice.")}</span>
            </div>
        </div>
    `;

    bindStressLabEvents(container, passedAllocations, options);
    if (typeof window !== "undefined" && window.lucide && window.lucide.createIcons) {
        window.lucide.createIcons();
    }
}

function bindStressLabEvents(container, passedAllocations, options) {
    const rerender = () => renderAdvancedStressTestingLab(labState.containerId, passedAllocations, options);

    container.querySelectorAll(".slab-mode-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            labState.portfolioMode = btn.getAttribute("data-port-mode");
            rerender();
        });
    });

    const switchPill = container.querySelector("#slab-portfolio-switcher-pill");
    if (switchPill) {
        switchPill.addEventListener("click", () => {
            labState.overrideAllocations = null;
            if (typeof window !== "undefined" && typeof window.openPortfolioSwitcherModal === "function") {
                window.openPortfolioSwitcherModal("all");
            }
        });
    }

    const capInp = container.querySelector("#slab-capital-input");
    if (capInp) {
        capInp.addEventListener("change", (e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v) && v >= 1000) {
                labState.capitalZar = v;
                labState._userEditedCapital = true;
                rerender();
            }
        });
    }

    // Hypothetical builder events
    container.querySelectorAll(".slab-hypo-weight").forEach(inp => {
        inp.addEventListener("change", (e) => {
            const t = inp.getAttribute("data-ticker");
            const v = Math.max(0, Math.min(100, Number(e.target.value) || 0));
            labState.hypotheticalAllocations[t] = v;
            rerender();
        });
    });
    container.querySelectorAll(".slab-hypo-rm").forEach(btn => {
        btn.addEventListener("click", () => {
            const t = btn.getAttribute("data-ticker");
            delete labState.hypotheticalAllocations[t];
            rerender();
        });
    });
    const addSel = container.querySelector("#slab-hypo-add-select");
    if (addSel) {
        addSel.addEventListener("change", (e) => {
            const t = e.target.value;
            if (t) {
                labState.hypotheticalAllocations[t] = (labState.hypotheticalAllocations[t] || 0) + 10;
                rerender();
            }
        });
    }
    const normBtn = container.querySelector("#btn-slab-hypo-norm");
    if (normBtn) {
        normBtn.addEventListener("click", () => {
            const keys = Object.keys(labState.hypotheticalAllocations).filter(k => labState.hypotheticalAllocations[k] > 0);
            const sum = keys.reduce((s, k) => s + labState.hypotheticalAllocations[k], 0);
            if (sum > 0) {
                let acc = 0;
                keys.forEach((k, idx) => {
                    if (idx === keys.length - 1) labState.hypotheticalAllocations[k] = Math.max(0, 100 - acc);
                    else {
                        const w = Math.round((labState.hypotheticalAllocations[k] / sum) * 100);
                        labState.hypotheticalAllocations[k] = w;
                        acc += w;
                    }
                });
                rerender();
            }
        });
    }

    // Category tabs
    container.querySelectorAll(".slab-cat-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            labState.activeCategory = btn.getAttribute("data-cat-id");
            if (labState.activeCategory !== "custom") {
                const firstInCat = STRESS_LAB_SCENARIOS.find(s => s.category === labState.activeCategory);
                if (firstInCat) labState.selectedScenarioId = firstInCat.id;
            }
            rerender();
        });
    });

    // Scenario buttons
    container.querySelectorAll(".slab-scen-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            labState.selectedScenarioId = btn.getAttribute("data-scen-id");
            rerender();
        });
    });

    // Historical severity scale
    const sevSlider = container.querySelector("#slab-hist-severity");
    if (sevSlider) {
        sevSlider.addEventListener("input", (e) => {
            labState.historicalSeverityScale = Number(e.target.value) || 1.0;
            rerender();
        });
    }

    // Custom combined shock sliders
    container.querySelectorAll(".slab-custom-slider").forEach(sl => {
        sl.addEventListener("change", (e) => {
            const k = sl.getAttribute("data-shock-key");
            labState.customShocks[k] = Number(e.target.value);
            rerender();
        });
    });

    // Custom shock presets
    container.querySelectorAll("[data-custom-preset]").forEach(btn => {
        btn.addEventListener("click", () => {
            const p = btn.getAttribute("data-custom-preset");
            if (p === "stagflation_weak_zar") {
                labState.customShocks = { name: "Stagflation + Weak ZAR", zarMovePct: -12, sarbRateBps: 200, cpiRatePct: 9.0, saEquityShockPct: -15, globalEquityShockPct: -15, techShockPct: -15, emShockPct: -10, goldShockPct: 15, pgmCommodityShockPct: -10 };
            } else if (p === "global_crash_cut") {
                labState.customShocks = { name: "Global Crash + SARB Cut", zarMovePct: -10, sarbRateBps: -200, cpiRatePct: 4.0, saEquityShockPct: -20, globalEquityShockPct: -25, techShockPct: -15, emShockPct: -10, goldShockPct: 15, pgmCommodityShockPct: -15 };
            } else if (p === "commodity_strong_zar") {
                labState.customShocks = { name: "Commodity Boom + Strong ZAR", zarMovePct: 10, sarbRateBps: -100, cpiRatePct: 4.0, saEquityShockPct: 12, globalEquityShockPct: 5, techShockPct: 0, emShockPct: 8, goldShockPct: 15, pgmCommodityShockPct: 20 };
            } else {
                labState.customShocks = { name: "Custom Combined Shock", zarMovePct: 0, sarbRateBps: 0, cpiRatePct: BASELINE_SA_CPI_PCT, saEquityShockPct: 0, globalEquityShockPct: 0, techShockPct: 0, emShockPct: 0, goldShockPct: 0, pgmCommodityShockPct: 0 };
            }
            rerender();
        });
    });

    // Pin current scenario to side-by-side comparison
    const pinBtn = container.querySelector("#btn-slab-pin-compare");
    if (pinBtn) {
        pinBtn.addEventListener("click", () => {
            if (labState.activeCategory === "custom") {
                const customObj = {
                    id: `custom_pin_${Date.now()}`,
                    category: "custom",
                    name: labState.customShocks.name || "Custom Combined Shock",
                    observationType: "CUSTOM_COMBINED_SIMULATION",
                    badge: "Custom Combined",
                    factors: { ...labState.customShocks }
                };
                labState.pinnedCustomScenarios = [customObj, ...labState.pinnedCustomScenarios].slice(0, 3);
            } else if (!labState.pinnedScenarioIds.includes(labState.selectedScenarioId)) {
                labState.pinnedScenarioIds = [labState.selectedScenarioId, ...labState.pinnedScenarioIds].slice(0, 6);
            }
            rerender();
        });
    }

    container.querySelectorAll(".slab-unpin-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const id = btn.getAttribute("data-unpin-id");
            labState.pinnedScenarioIds = labState.pinnedScenarioIds.filter(x => x !== id);
            labState.pinnedCustomScenarios = labState.pinnedCustomScenarios.filter(x => x.id !== id);
            rerender();
        });
    });
}

/**
 * Navigates to the Stress Testing Lab inside Backtester pre-loaded with any portfolio.
 */
export function launchStressTestingLabForPortfolio(allocations, meta = {}) {
    if (typeof sessionStorage !== "undefined" && allocations && Object.keys(allocations).length > 0) {
        try {
            sessionStorage.setItem("jse_stress_lab_handoff", JSON.stringify({
                allocations,
                portfolioName: meta.portfolioName || "Selected Portfolio",
                capitalZar: Number(meta.capitalZar) || 500000
            }));
        } catch (_) {}
    }
    if (typeof window !== "undefined") {
        if (typeof window.closeCommandGlobalModal === "function") window.closeCommandGlobalModal();
        if (typeof window.activateTabAndPanel === "function") {
            window.activateTabAndPanel("backtester");
            setTimeout(() => {
                const el = document.getElementById("advanced-stress-lab-container");
                if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
            }, 200);
        } else {
            window.location.href = "backtester.html?focus=stress";
        }
    }
}

if (typeof subscribe === "function") {
    try {
        subscribe("activeUserPortfolio", () => {
            labState.overrideAllocations = null;
            if (typeof document !== "undefined" && document.getElementById(labState.containerId)) {
                renderAdvancedStressTestingLab(labState.containerId);
            }
        });
    } catch (_) {}
}

if (typeof window !== "undefined") {
    window.renderAdvancedStressTestingLab = renderAdvancedStressTestingLab;
    window.launchStressTestingLabForPortfolio = launchStressTestingLabForPortfolio;
}
