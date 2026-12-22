/**
 * js/modules/dividendIntelligenceUi.js
 * JSE ETF Analyzer — Interactive Dividend & Income Intelligence Workspace UI
 *
 * Mounts inside #dividend-explorer-panel (dividends.html) alongside the SENS Registry,
 * providing 5 interactive workspaces:
 *   1. Portfolio Income Dashboard (Monthly, Annual, By ETF, By Asset Class, Reinvested vs Withdrawn charts)
 *   2. Income Forecaster (Initial Capital, Monthly Contributions, DRIP vs Withdraw, 1/3/5/10/20Y projections)
 *   3. Interactive Dividend Calendar (Upcoming Events, Declaration, LDT, Ex-Date, Record, Payment, Expected Income)
 *   4. Historical Tracking & Analysis (Trailing/Forward Yield, Dist/Unit, Growth, Consistency, Frequency, Component Mix)
 *   5. Configurable SA Tax Analysis & Dividend Alerts Centre
 */

import { state, subscribe } from "../core/state.js";
import { collectDiagnosablePortfolios } from "./portfolioDoctorEngine.js";
import {
    DEFAULT_SA_TAX_ASSUMPTIONS,
    TAX_WRAPPER_PRESETS,
    MONTH_NAMES,
    DIVIDEND_TAX_DISCLAIMER,
    buildComprehensiveDividendIntelligence,
    forecastPortfolioIncome
} from "./dividendIntelligenceEngine.js";

let monthlyChartInst = null;
let growthChartInst = null;
let forecasterChartInst = null;

const divUiState = {
    containerId: "dividend-intelligence-suite-container",
    activeTab: "dashboard", // dashboard | forecaster | calendar | analysis | tax_alerts
    selectedPortfolioId: null,
    customAllocations: null, // optional user overrides inside Income Forecaster
    initialInvestmentZar: 250000,
    monthlyContributionZar: 5000,
    reinvestDistributions: true,
    investmentPeriodYears: 20,
    capitalGrowthPct: 6.5,
    distributionGrowthPct: 5.0,
    calendarMonthFilter: "all",
    calendarViewMode: "schedule", // schedule | grid
    calendarYear: new Date().getUTCFullYear(),
    calendarMonth: new Date().getUTCMonth(),
    selectedCalendarIso: null,
    taxAssumptions: { ...DEFAULT_SA_TAX_ASSUMPTIONS }
};

function esc(s) {
    return String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function fmtZar(v) {
    const n = Number(v) || 0;
    const sign = n < 0 ? "-" : "";
    return `${sign}R ${Math.abs(Math.round(n)).toLocaleString("en-ZA")}`;
}

function resolvePortfolioTarget() {
    const ports = collectDiagnosablePortfolios();
    const activeGlobal = state && state.activeUserPortfolio;
    if (activeGlobal && activeGlobal.allocations && Object.keys(activeGlobal.allocations).filter(t => Number(activeGlobal.allocations[t]) > 0).length > 0) {
        const isTfsa = String(activeGlobal.account_type || activeGlobal.wrapper || "").toLowerCase().includes("tfsa");
        return {
            ports,
            chosen: {
                id: activeGlobal.portfolio_id || activeGlobal.id || "active_global",
                name: activeGlobal.portfolio_name || activeGlobal.name || "Active Portfolio",
                source: isTfsa ? "tfsa" : "builder",
                allocations: { ...activeGlobal.allocations },
                capitalZar: Number(activeGlobal.initialCapital || activeGlobal.capital || 250000)
            }
        };
    }
    const chosen = ports.find(p => p.source === "builder")
        || ports.find(p => p.source === "tracker")
        || ports.find(p => p.id === "preset:income")
        || ports[0]
        || {
            id: "default_income",
            name: "High Income JSE ETF Model",
            source: "preset",
            allocations: { STXDIV: 30, STXGVI: 25, STXPRO: 25, STX40: 20 },
            capitalZar: 250000
        };
    return { ports, chosen };
}

function destroyCharts() {
    if (monthlyChartInst) { try { monthlyChartInst.destroy(); } catch (_) {} monthlyChartInst = null; }
    if (growthChartInst) { try { growthChartInst.destroy(); } catch (_) {} growthChartInst = null; }
    if (forecasterChartInst) { try { forecasterChartInst.destroy(); } catch (_) {} forecasterChartInst = null; }
}

function renderForecasterChart(forecast) {
    if (typeof Chart === "undefined") return;
    if (forecasterChartInst) { try { forecasterChartInst.destroy(); } catch (_) {} forecasterChartInst = null; }
    const canvas = document.getElementById("divi-forecaster-chart");
    if (!canvas || !forecast || forecast.isEmpty) return;

    const maxYr = Math.min(forecast.reinvestedSeries.length, divUiState.investmentPeriodYears || 20);
    const dripSlice = forecast.reinvestedSeries.slice(0, maxYr);
    const cashSlice = forecast.withdrawnSeries.slice(0, maxYr);
    const activeIsDrip = divUiState.reinvestDistributions;

    forecasterChartInst = new Chart(canvas.getContext("2d"), {
        type: "line",
        data: {
            labels: dripSlice.map(p => `Yr ${p.year}`),
            datasets: [
                {
                    label: "Reinvested (DRIP) Annual Net Income",
                    data: dripSlice.map(p => p.annualNetIncomeZar),
                    borderColor: "#2ec282",
                    backgroundColor: activeIsDrip ? "rgba(46, 194, 130, 0.16)" : "transparent",
                    fill: activeIsDrip,
                    borderWidth: activeIsDrip ? 3 : 1.5,
                    borderDash: activeIsDrip ? [] : [5, 4],
                    tension: 0.28,
                    pointRadius: 2.5
                },
                {
                    label: "Withdrawn (Cash) Annual Net Income",
                    data: cashSlice.map(p => p.annualNetIncomeZar),
                    borderColor: "#f59e0b",
                    backgroundColor: !activeIsDrip ? "rgba(245, 158, 11, 0.16)" : "transparent",
                    fill: !activeIsDrip,
                    borderWidth: !activeIsDrip ? 3 : 1.5,
                    borderDash: !activeIsDrip ? [] : [5, 4],
                    tension: 0.28,
                    pointRadius: 2.5
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { labels: { color: "#cbd5e1", font: { size: 10 } } } },
            scales: {
                x: { ticks: { color: "#94a3b8" }, grid: { color: "rgba(255,255,255,0.05)" } },
                y: { ticks: { color: "#94a3b8", callback: v => `R${Number(v).toLocaleString("en-ZA")}` }, grid: { color: "rgba(255,255,255,0.06)" } }
            }
        }
    });
}

function renderDashboardCharts(intel, forecast) {
    if (typeof Chart === "undefined") return;
    destroyCharts();

    const mCanvas = document.getElementById("divi-monthly-chart");
    if (mCanvas && intel && !intel.isEmpty) {
        const sched = intel.calendar.monthlySchedule;
        monthlyChartInst = new Chart(mCanvas.getContext("2d"), {
            type: "bar",
            data: {
                labels: sched.map(m => m.monthName),
                datasets: [
                    { label: "Gross Expected (ZAR)", data: sched.map(m => m.grossZar), backgroundColor: "rgba(212, 168, 75, 0.35)", borderColor: "#d4a84b", borderWidth: 1, borderRadius: 4 },
                    { label: "Est. Net After Tax (ZAR)", data: sched.map(m => m.netZar), backgroundColor: "rgba(46, 194, 130, 0.72)", borderColor: "#2ec282", borderWidth: 1, borderRadius: 4 }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { labels: { color: "#cbd5e1", font: { size: 10 } } } },
                scales: {
                    x: { ticks: { color: "#94a3b8" }, grid: { color: "rgba(255,255,255,0.05)" } },
                    y: { ticks: { color: "#94a3b8", callback: v => `R${Number(v).toLocaleString("en-ZA")}` }, grid: { color: "rgba(255,255,255,0.06)" } }
                }
            }
        });
    }

    const gCanvas = document.getElementById("divi-growth-chart");
    if (gCanvas && forecast && !forecast.isEmpty) {
        const labels = forecast.reinvestedSeries.map(p => `Yr ${p.year}`);
        growthChartInst = new Chart(gCanvas.getContext("2d"), {
            type: "line",
            data: {
                labels,
                datasets: [
                    {
                        label: "Annual Net Income — Reinvested (DRIP)",
                        data: forecast.reinvestedSeries.map(p => p.annualNetIncomeZar),
                        borderColor: "#2ec282",
                        backgroundColor: "rgba(46, 194, 130, 0.12)",
                        fill: true,
                        tension: 0.28,
                        borderWidth: 2.5,
                        pointRadius: 2
                    },
                    {
                        label: "Annual Net Income — Withdrawn (Cash)",
                        data: forecast.withdrawnSeries.map(p => p.annualNetIncomeZar),
                        borderColor: "#f59e0b",
                        borderDash: [5, 4],
                        fill: false,
                        tension: 0.28,
                        borderWidth: 2,
                        pointRadius: 2
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { labels: { color: "#cbd5e1", font: { size: 10 } } } },
                scales: {
                    x: { ticks: { color: "#94a3b8" }, grid: { color: "rgba(255,255,255,0.05)" } },
                    y: { ticks: { color: "#94a3b8", callback: v => `R${Number(v).toLocaleString("en-ZA")}` }, grid: { color: "rgba(255,255,255,0.06)" } }
                }
            }
        });
    }
}

function alertBadgeStyle(sev) {
    if (sev === "HIGH") return "color:#e55661;background:rgba(229, 86, 97,0.14);border:1px solid rgba(229, 86, 97,0.38);";
    if (sev === "MEDIUM") return "color:#fbbf24;background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.38);";
    return "color:#d4a84b;background:rgba(212, 168, 75,0.12);border:1px solid rgba(212, 168, 75,0.35);";
}

function renderDashboardTab(intel, forecast) {
    const s = intel.summary;
    const m10 = forecast.milestones.find(m => m.year === 10);
    return `
        <!-- Core Income KPI Strip -->
        <div class="divi-kpi-grid">
            <div class="divi-kpi">
                <span>Portfolio Weighted Yield</span>
                <strong style="color:#2ec282;">${s.portfolioForwardYieldPct.toFixed(2)}%</strong>
                <small>Trailing 12M: ${s.portfolioTrailingYieldPct.toFixed(2)}%</small>
            </div>
            <div class="divi-kpi">
                <span>Est. Monthly Net Income</span>
                <strong style="color:var(--accent);">${fmtZar(s.monthlyNetAverageZar)}/mo</strong>
                <small>Gross: ${fmtZar(s.monthlyGrossAverageZar)}/mo</small>
            </div>
            <div class="divi-kpi">
                <span>Est. Annual Net Income</span>
                <strong>${fmtZar(s.annualNetIncomeZar)}/yr</strong>
                <small>Gross: ${fmtZar(s.annualGrossIncomeZar)}/yr</small>
            </div>
            <div class="divi-kpi">
                <span>Est. Effective Tax Rate</span>
                <strong style="color:#fbbf24;">${s.effectiveTaxRatePct.toFixed(1)}%</strong>
                <small>Est. tax: ${fmtZar(s.annualEstimatedTaxZar)}/yr</small>
            </div>
            <div class="divi-kpi">
                <span>10Y DRIP vs Cash Edge</span>
                <strong style="color:#2ec282;">+${fmtZar(m10?.dripAnnualNetAdvantageZar || 0)}/yr</strong>
                <small>Extra portfolio value: +${fmtZar(m10?.dripPortfolioValueAdvantageZar || 0)}</small>
            </div>
        </div>

        <!-- Charts Row: Monthly Distribution Waterfall + Reinvested vs Withdrawn Growth -->
        <div class="divi-grid-2">
            <div class="divi-card">
                <div class="divi-card-title">Monthly Projected Portfolio Income (Gross vs Est. Net)</div>
                <div style="position:relative;height:230px;width:100%;"><canvas id="divi-monthly-chart"></canvas></div>
            </div>
            <div class="divi-card">
                <div class="divi-card-title">Projected Annual Net Income Growth: Reinvested (DRIP) vs Withdrawn</div>
                <div style="position:relative;height:230px;width:100%;"><canvas id="divi-growth-chart"></canvas></div>
            </div>
        </div>

        <!-- Income by ETF & Income by Asset Class -->
        <div class="divi-grid-2">
            <div class="divi-card">
                <div class="divi-card-title">Income Breakdown by ETF</div>
                <div style="overflow-x:auto;">
                    <table class="divi-table">
                        <thead><tr><th>ETF</th><th class="num">Weight</th><th class="num">Fwd Yield</th><th class="num">Gross / Yr</th><th class="num">Est. Net / Yr</th><th>Freq</th></tr></thead>
                        <tbody>
                            ${intel.etfAnalyses.map(e => `
                                <tr>
                                    <td><strong>${esc(e.ticker)}</strong><div class="divi-sub">${esc(e.name)}</div></td>
                                    <td class="num">${e.weightPct.toFixed(1)}%</td>
                                    <td class="num" style="font-weight:700;color:#2ec282;">${e.forwardIndicatedYieldPct.toFixed(2)}%</td>
                                    <td class="num">${fmtZar(e.annualGrossZar)}</td>
                                    <td class="num" style="font-weight:700;color:var(--accent);">${fmtZar(e.annualNetZar)}</td>
                                    <td><span class="divi-chip">${esc(e.frequency)}</span></td>
                                </tr>
                            `).join("")}
                        </tbody>
                    </table>
                </div>
            </div>

            <div class="divi-card">
                <div class="divi-card-title">Income Breakdown by Asset Class</div>
                ${intel.incomeByAssetClass.map(ac => `
                    <div class="divi-bar-row">
                        <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:3px;">
                            <span><strong>${esc(ac.assetClass)}</strong> (${ac.weightPct}% alloc)</span>
                            <span><strong>${fmtZar(ac.annualGrossZar)}</strong> gross (${ac.shareOfIncomePct}% of income)</span>
                        </div>
                        <div class="divi-bar-track">
                            <div class="divi-bar-fill" style="width:${Math.min(100, ac.shareOfIncomePct)}%;background:var(--accent);"></div>
                        </div>
                    </div>
                `).join("")}

                <div class="divi-card-title" style="margin-top:14px;">Active Dividend Alerts (${intel.alerts.length})</div>
                ${intel.alerts.length === 0
                    ? `<div class="divi-sub">No imminent ex-dates or distribution reductions flagged for this portfolio.</div>`
                    : `<div style="display:flex;flex-direction:column;gap:6px;">
                        ${intel.alerts.slice(0, 4).map(a => `
                            <div class="divi-alert-row">
                                <span class="divi-alert-pill" style="${alertBadgeStyle(a.severity)}">${esc(a.type.replace(/_/g, " "))}</span>
                                <div>
                                    <strong style="font-size:11.5px;">${esc(a.title)}</strong>
                                    <div class="divi-sub">${esc(a.detail)}</div>
                                </div>
                            </div>
                        `).join("")}
                    </div>`}
            </div>
        </div>
    `;
}

function renderForecasterTab(intel, forecast, activeAllocations) {
    const isDrip = divUiState.reinvestDistributions;
    const horizon = divUiState.investmentPeriodYears || 20;
    const activeSeries = isDrip ? forecast.reinvestedSeries : forecast.withdrawnSeries;
    const horizonPt = activeSeries[Math.min(activeSeries.length - 1, horizon - 1)] || activeSeries[activeSeries.length - 1];
    const dripPt = forecast.reinvestedSeries[Math.min(forecast.reinvestedSeries.length - 1, horizon - 1)] || forecast.reinvestedSeries[forecast.reinvestedSeries.length - 1];
    const cashPt = forecast.withdrawnSeries[Math.min(forecast.withdrawnSeries.length - 1, horizon - 1)] || forecast.withdrawnSeries[forecast.withdrawnSeries.length - 1];

    const allocEntries = Object.entries(activeAllocations || {});
    const totalWeight = allocEntries.reduce((s, [, w]) => s + (Number(w) || 0), 0);
    const catalogTickers = (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0)
        ? window.etfs.map(e => ({ ticker: e.ticker, name: e.name })).sort((a, b) => a.ticker.localeCompare(b.ticker))
        : ["STX40", "STXDIV", "STXPRO", "CSPROP", "STXGVI", "STXILB", "STXTRA", "SYG500", "STXWDM", "STXFIN", "STXIND", "CTOP50"].map(t => ({ ticker: t, name: t }));

    return `
        <div class="divi-card" style="margin-bottom:14px;">
            <div class="divi-card-title">Income Forecasting Controls (Compounding Model Projection)</div>
            <div class="divi-inputs-row">
                <div>
                    <label class="divi-label">Initial Investment (ZAR)</label>
                    <input id="divi-init-cap" type="number" class="divi-input" min="1000" step="25000" value="${divUiState.initialInvestmentZar}" />
                </div>
                <div>
                    <label class="divi-label">Monthly Contribution (ZAR)</label>
                    <input id="divi-monthly-contrib" type="number" class="divi-input" min="0" step="500" value="${divUiState.monthlyContributionZar}" />
                </div>
                <div>
                    <label class="divi-label">Investment Period (Years)</label>
                    <select id="divi-period-years" class="divi-select">
                        ${[1, 3, 5, 10, 15, 20, 25, 30].map(y => `<option value="${y}" ${divUiState.investmentPeriodYears === y ? "selected" : ""}>${y} ${y === 1 ? "Year" : "Years"}</option>`).join("")}
                    </select>
                </div>
                <div>
                    <label class="divi-label">Capital Growth % p.a.</label>
                    <input id="divi-cap-growth" type="number" class="divi-input" min="0" max="15" step="0.5" value="${divUiState.capitalGrowthPct}" />
                </div>
                <div>
                    <label class="divi-label">Dist. Growth % p.a.</label>
                    <input id="divi-dist-growth" type="number" class="divi-input" min="0" max="15" step="0.5" value="${divUiState.distributionGrowthPct}" />
                </div>
                <div>
                    <label class="divi-label">Distribution Preference</label>
                    <select id="divi-drip-select" class="divi-select">
                        <option value="true" ${isDrip ? "selected" : ""}>Reinvest Distributions (DRIP)</option>
                        <option value="false" ${!isDrip ? "selected" : ""}>Withdraw Cash Distributions</option>
                    </select>
                </div>
            </div>

            <!-- Interactive ETF Allocation Builder inside Forecaster -->
            <div style="margin-top:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.08);">
                <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
                    <span class="divi-label" style="margin:0;">Forecast ETF Allocations (Total: <strong style="color:${Math.abs(totalWeight - 100) < 0.5 ? '#2ec282' : '#fbbf24'};">${totalWeight.toFixed(1)}%</strong>)</span>
                    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                        <select id="divi-fc-add-etf" class="divi-select" style="width:180px;font-size:11px;padding:4px 8px;">
                            <option value="">+ Add ETF to Forecast...</option>
                            ${catalogTickers.map(e => `<option value="${esc(e.ticker)}">${esc(e.ticker)} — ${esc(e.name)}</option>`).join("")}
                        </select>
                        <button type="button" id="divi-fc-normalize" class="divi-month-btn">Normalize 100%</button>
                        ${divUiState.customAllocations ? `<button type="button" id="divi-fc-reset-alloc" class="divi-month-btn">Reset to Portfolio</button>` : ""}
                    </div>
                </div>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px;">
                    ${allocEntries.map(([t, w]) => `
                        <div style="display:flex;align-items:center;gap:6px;padding:5px 8px;border-radius:6px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);">
                            <strong style="font-size:11.5px;min-width:56px;">${esc(t)}</strong>
                            <input type="number" class="divi-input divi-fc-alloc-input" data-fc-ticker="${esc(t)}" min="0" max="100" step="1" value="${Number(w).toFixed(1)}" style="width:68px;padding:3px 6px;font-size:11px;text-align:right;" />
                            <span style="font-size:10px;color:var(--text-muted);">%</span>
                            ${allocEntries.length > 1 ? `<button type="button" class="divi-month-btn divi-fc-del-etf" data-fc-del="${esc(t)}" title="Remove ${esc(t)}" style="margin-left:auto;padding:2px 6px;">&times;</button>` : ""}
                        </div>
                    `).join("")}
                </div>
            </div>
        </div>

        <!-- Active Strategy Horizon Summary KPI Strip -->
        <div class="divi-kpi-grid" style="margin-bottom:14px;">
            <div class="divi-kpi">
                <span>Selected Mode (${horizon}Y Horizon)</span>
                <strong style="color:${isDrip ? '#2ec282' : '#fbbf24'};">${isDrip ? "DRIP Reinvested" : "Cash Withdrawn"}</strong>
                <small>Starting Fwd Yield: ${forecast.assumptions.startingForwardYieldPct}%</small>
            </div>
            <div class="divi-kpi">
                <span>Year ${horizon} Annual Net Income</span>
                <strong style="color:#2ec282;">${fmtZar(horizonPt?.annualNetIncomeZar || 0)}/yr</strong>
                <small>${fmtZar(horizonPt?.monthlyNetIncomeZar || 0)}/mo est. net</small>
            </div>
            <div class="divi-kpi">
                <span>Year ${horizon} Portfolio Value</span>
                <strong style="color:var(--accent);">${fmtZar(horizonPt?.portfolioValueZar || 0)}</strong>
                <small>Contributed: ${fmtZar(horizonPt?.totalContributedZar || 0)}</small>
            </div>
            <div class="divi-kpi">
                <span>Year ${horizon} Yield on Cost</span>
                <strong>${(horizonPt?.yieldOnCostPct || 0).toFixed(2)}%</strong>
                <small>DRIP Income Edge: +${fmtZar((dripPt?.annualNetIncomeZar || 0) - (cashPt?.annualNetIncomeZar || 0))}/yr</small>
            </div>
        </div>

        <!-- Forecaster Projection Chart -->
        <div class="divi-card" style="margin-bottom:14px;">
            <div class="divi-card-title">Projected Annual Net Income Curve (Years 1–${horizon}) — Active Strategy Highlighted</div>
            <div style="position:relative;height:220px;width:100%;"><canvas id="divi-forecaster-chart"></canvas></div>
        </div>

        <div class="divi-card">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
                <div class="divi-card-title" style="margin:0;">Projected Income Milestones: 1, 3, 5, 10 &amp; 20 Years (${isDrip ? "Active: DRIP Reinvested" : "Active: Cash Withdrawn"})</div>
                <span class="divi-chip">Model Projection &bull; Horizon ${horizon}Y &bull; Starting Fwd Yield ${forecast.assumptions.startingForwardYieldPct}%</span>
            </div>
            <div style="overflow-x:auto;">
                <table class="divi-table">
                    <thead>
                        <tr>
                            <th>Horizon</th>
                            <th class="num">Total Contributed</th>
                            <th class="num">End Value (${isDrip ? "DRIP" : "Cash"})</th>
                            <th class="num">Annual Net (${isDrip ? "DRIP" : "Cash"})</th>
                            <th class="num">Monthly Net (${isDrip ? "DRIP" : "Cash"})</th>
                            <th class="num">${isDrip ? "Withdrawn Net / Yr" : "DRIP Net / Yr"}</th>
                            <th class="num">Yield on Cost</th>
                            <th class="num">DRIP Value Edge</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${forecast.milestones.map(m => {
                            const active = isDrip ? m.reinvested : m.withdrawn;
                            const alt = isDrip ? m.withdrawn : m.reinvested;
                            const isSelectedYr = m.year === horizon;
                            return `
                                <tr style="${isSelectedYr ? 'background:rgba(212, 168, 75,0.08);' : ''}">
                                    <td><strong>Year ${m.year}${isSelectedYr ? " ★" : ""}</strong></td>
                                    <td class="num">${fmtZar(active.totalContributedZar)}</td>
                                    <td class="num" style="font-weight:700;">${fmtZar(active.portfolioValueZar)}</td>
                                    <td class="num" style="font-weight:800;color:${isDrip ? '#2ec282' : '#fbbf24'};">${fmtZar(active.annualNetIncomeZar)}/yr</td>
                                    <td class="num" style="font-weight:700;color:var(--accent);">${fmtZar(active.monthlyNetIncomeZar)}/mo</td>
                                    <td class="num" style="color:var(--text-secondary);">${fmtZar(alt.annualNetIncomeZar)}/yr</td>
                                    <td class="num">${active.yieldOnCostPct.toFixed(2)}%</td>
                                    <td class="num" style="color:#2ec282;font-weight:700;">+${fmtZar(m.dripPortfolioValueAdvantageZar)}</td>
                                </tr>
                            `;
                        }).join("")}
                    </tbody>
                </table>
            </div>
            <div class="divi-sub" style="margin-top:8px;">${esc(forecast.assumptions.disclaimer)}</div>
        </div>
    `;
}

function renderCalendarTab(intel) {
    const events = intel.calendar.upcomingEvents.filter(ev => {
        if (divUiState.calendarMonthFilter === "all") return true;
        const mIdx = new Date(`${ev.exDividendDate}T00:00:00Z`).getUTCMonth();
        return String(mIdx) === String(divUiState.calendarMonthFilter);
    });

    return `
        <div class="divi-card">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
                <div class="divi-card-title" style="margin:0;">Interactive 12-Month Forward Dividend Calendar (${events.length} Events)</div>
                <div style="display:flex;gap:4px;flex-wrap:wrap;">
                    <button type="button" class="divi-month-btn ${divUiState.calendarMonthFilter === 'all' ? 'active' : ''}" data-cal-month="all">All 12M</button>
                    ${MONTH_NAMES.map((m, idx) => `
                        <button type="button" class="divi-month-btn ${String(divUiState.calendarMonthFilter) === String(idx) ? 'active' : ''}" data-cal-month="${idx}">${m}</button>
                    `).join("")}
                </div>
            </div>

            <div style="overflow-x:auto;">
                <table class="divi-table">
                    <thead>
                        <tr>
                            <th>ETF</th>
                            <th>Declared</th>
                            <th>LDT (Last Day to Trade)</th>
                            <th>Ex-Dividend</th>
                            <th>Record Date</th>
                            <th>Payment Date</th>
                            <th class="num">Amt / Unit</th>
                            <th>Component Mix</th>
                            <th class="num">Expected Gross</th>
                            <th class="num">Est. Net</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${events.length === 0
                            ? `<tr><td colspan="10" style="text-align:center;color:var(--text-muted);padding:18px;">No scheduled distributions for the selected month filter.</td></tr>`
                            : events.map(ev => `
                                <tr>
                                    <td><strong>${esc(ev.ticker)}</strong><div class="divi-sub">${esc(ev.distributionType)}</div></td>
                                    <td>${esc(ev.declarationDate)}</td>
                                    <td style="font-weight:700;color:#fbbf24;">${esc(ev.lastDayToTrade)}</td>
                                    <td style="font-weight:700;color:var(--accent);">${esc(ev.exDividendDate)}</td>
                                    <td>${esc(ev.recordDate)}</td>
                                    <td style="color:#2ec282;font-weight:700;">${esc(ev.paymentDate)}</td>
                                    <td class="num">R ${ev.amountPerUnitZar.toFixed(4)}</td>
                                    <td style="font-size:10px;">
                                        ${ev.components.dividendPct > 0 ? `<span class="divi-chip">Div ${ev.components.dividendPct}%</span>` : ""}
                                        ${ev.components.interestPct > 0 ? `<span class="divi-chip">Int ${ev.components.interestPct}%</span>` : ""}
                                        ${ev.components.reitPct > 0 ? `<span class="divi-chip">REIT ${ev.components.reitPct}%</span>` : ""}
                                        ${ev.components.otherPct > 0 ? `<span class="divi-chip">For/Oth ${ev.components.otherPct}%</span>` : ""}
                                    </td>
                                    <td class="num">${fmtZar(ev.expectedGrossZar)}</td>
                                    <td class="num" style="font-weight:700;color:#2ec282;">${fmtZar(ev.expectedNetZar)}</td>
                                </tr>
                            `).join("")}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

function renderAnalysisTab(intel) {
    return `
        <div class="divi-card" style="margin-bottom:14px;">
            <div class="divi-card-title">Per-ETF Quantitative Dividend Analysis</div>
            <div style="overflow-x:auto;">
                <table class="divi-table">
                    <thead>
                        <tr>
                            <th>ETF</th>
                            <th class="num">Trailing 12M Yield</th>
                            <th class="num">Forward Yield</th>
                            <th class="num">Annual Dist / Unit</th>
                            <th class="num">YoY Dist Growth</th>
                            <th class="num">Consistency</th>
                            <th>Frequency</th>
                            <th>Component Breakdown</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${intel.etfAnalyses.map(e => `
                            <tr>
                                <td><strong>${esc(e.ticker)}</strong><div class="divi-sub">${esc(e.name)}</div></td>
                                <td class="num">${e.trailing12mYieldPct.toFixed(2)}%</td>
                                <td class="num" style="font-weight:700;color:#2ec282;">${e.forwardIndicatedYieldPct.toFixed(2)}%</td>
                                <td class="num">R ${e.annualDistributionPerUnitZar.toFixed(4)}</td>
                                <td class="num" style="font-weight:700;color:${e.distributionGrowthPct >= 0 ? '#2ec282' : '#e55661'};">${e.distributionGrowthPct >= 0 ? "+" : ""}${e.distributionGrowthPct.toFixed(1)}%</td>
                                <td class="num"><strong>${e.consistencyScore}/100</strong> <span class="divi-sub">${esc(e.consistencyRating)}</span></td>
                                <td><span class="divi-chip">${esc(e.frequency)}</span></td>
                                <td style="font-size:10px;">
                                    Div ${e.components.dividendPct}% &bull; Int ${e.components.interestPct}% &bull; REIT ${e.components.reitPct}% &bull; Other ${e.components.otherPct}%
                                </td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>
        </div>

        <div class="divi-card">
            <div class="divi-card-title">Historical &amp; Tracked ETF Distribution Ledger (${intel.historicalLedger.length} Records)</div>
            <div style="overflow-x:auto;max-height:320px;overflow-y:auto;">
                <table class="divi-table">
                    <thead>
                        <tr>
                            <th>ETF</th>
                            <th>Declared</th>
                            <th>LDT</th>
                            <th>Ex-Date</th>
                            <th>Record</th>
                            <th>Payment</th>
                            <th class="num">Amount / Unit</th>
                            <th>Status</th>
                            <th>Source</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${intel.historicalLedger.slice(0, 40).map(ev => `
                            <tr>
                                <td><strong>${esc(ev.ticker)}</strong></td>
                                <td>${esc(ev.declarationDate)}</td>
                                <td>${esc(ev.lastDayToTrade)}</td>
                                <td>${esc(ev.exDividendDate)}</td>
                                <td>${esc(ev.recordDate)}</td>
                                <td>${esc(ev.paymentDate)}</td>
                                <td class="num" style="font-weight:700;">R ${ev.amountPerUnitZar.toFixed(4)}</td>
                                <td><span class="divi-chip">${esc(ev.status)}</span></td>
                                <td class="divi-sub">${esc(ev.provenance)}</td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

function renderTaxAlertsTab(intel) {
    const t = intel.taxAnalysis;
    const cfg = t.assumptions;
    const res = t.taxResult;

    return `
        <div class="divi-grid-2">
            <!-- Configurable Tax Analysis -->
            <div class="divi-card">
                <div class="divi-card-title">Configurable SA Distribution Tax Analysis (Gross vs Estimated Net)</div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
                    ${Object.entries(TAX_WRAPPER_PRESETS).map(([key, p]) => `
                        <button type="button" class="divi-tax-preset-btn ${cfg.accountType === key ? 'active' : ''}" data-tax-preset="${key}">${esc(p.label)}</button>
                    `).join("")}
                </div>

                <div class="divi-inputs-row" style="margin-bottom:12px;">
                    <div>
                        <label class="divi-label">SA DWT Rate (%)</label>
                        <input id="divi-tax-dwt" type="number" class="divi-input" min="0" max="45" step="1" value="${cfg.dwtRatePct}" />
                    </div>
                    <div>
                        <label class="divi-label">Marginal Income Tax (%)</label>
                        <input id="divi-tax-marginal" type="number" class="divi-input" min="0" max="45" step="1" value="${cfg.marginalIncomeTaxPct}" />
                    </div>
                    <div>
                        <label class="divi-label">Interest Exemption (ZAR)</label>
                        <input id="divi-tax-exempt" type="number" class="divi-input" min="0" step="1000" value="${cfg.interestExemptionZar >= 9999999 ? 0 : cfg.interestExemptionZar}" />
                    </div>
                    <div>
                        <label class="divi-label">Foreign WHT (%)</label>
                        <input id="divi-tax-foreign" type="number" class="divi-input" min="0" max="35" step="1" value="${cfg.foreignWhtRatePct}" />
                    </div>
                </div>

                <table class="divi-table">
                    <thead><tr><th>Distribution Component</th><th class="num">Gross Annual</th><th class="num">Est. Tax</th><th class="num">Est. Net</th></tr></thead>
                    <tbody>
                        <tr>
                            <td>Local Dividends (DWT ${cfg.dwtRatePct}%)</td>
                            <td class="num">${fmtZar(t.componentsGross.dividendZar)}</td>
                            <td class="num" style="color:#e55661;">-${fmtZar(res.breakdown.dividendTaxZar)}</td>
                            <td class="num" style="color:#2ec282;font-weight:700;">${fmtZar(t.componentsGross.dividendZar - res.breakdown.dividendTaxZar)}</td>
                        </tr>
                        <tr>
                            <td>Interest Income (Exempt used: ${fmtZar(res.breakdown.interestExemptUsedZar)})</td>
                            <td class="num">${fmtZar(t.componentsGross.interestZar)}</td>
                            <td class="num" style="color:#e55661;">-${fmtZar(res.breakdown.interestTaxZar)}</td>
                            <td class="num" style="color:#2ec282;font-weight:700;">${fmtZar(t.componentsGross.interestZar - res.breakdown.interestTaxZar)}</td>
                        </tr>
                        <tr>
                            <td>REIT Distributions (Marginal ${cfg.marginalIncomeTaxPct}%)</td>
                            <td class="num">${fmtZar(t.componentsGross.reitZar)}</td>
                            <td class="num" style="color:#e55661;">-${fmtZar(res.breakdown.reitTaxZar)}</td>
                            <td class="num" style="color:#2ec282;font-weight:700;">${fmtZar(t.componentsGross.reitZar - res.breakdown.reitTaxZar)}</td>
                        </tr>
                        <tr>
                            <td>Foreign / Other Components (WHT ${cfg.foreignWhtRatePct}%)</td>
                            <td class="num">${fmtZar(t.componentsGross.otherZar)}</td>
                            <td class="num" style="color:#e55661;">-${fmtZar(res.breakdown.foreignTaxZar)}</td>
                            <td class="num" style="color:#2ec282;font-weight:700;">${fmtZar(t.componentsGross.otherZar - res.breakdown.foreignTaxZar)}</td>
                        </tr>
                        <tr style="background:rgba(212, 168, 75,0.06);">
                            <td><strong>Total Portfolio Distributions</strong></td>
                            <td class="num"><strong>${fmtZar(res.grossZar)}</strong></td>
                            <td class="num" style="color:#e55661;"><strong>-${fmtZar(res.totalTaxZar)} (${res.effectiveTaxRatePct}%)</strong></td>
                            <td class="num" style="color:#2ec282;"><strong>${fmtZar(res.netZar)}</strong></td>
                        </tr>
                    </tbody>
                </table>
                <div class="divi-tax-notice">${esc(DIVIDEND_TAX_DISCLAIMER)}</div>
            </div>

            <!-- Dividend Alerts Centre -->
            <div class="divi-card">
                <div class="divi-card-title">Dividend &amp; Distribution Alerts (${intel.alerts.length} Active)</div>
                <p class="divi-sub" style="margin-top:0;margin-bottom:10px;">
                    Monitors new distribution declarations, material payout changes (&ge;&plusmn;15%), payout reductions or suspensions, and approaching ex-dividend / LDT dates.
                </p>
                ${intel.alerts.length === 0
                    ? `<div class="divi-sub">All tracked portfolio distributions are on schedule with no reductions or imminent ex-dates in the next 21 days.</div>`
                    : `<div style="display:flex;flex-direction:column;gap:8px;">
                        ${intel.alerts.map(a => `
                            <div class="divi-alert-row">
                                <span class="divi-alert-pill" style="${alertBadgeStyle(a.severity)}">${esc(a.type.replace(/_/g, " "))}</span>
                                <div>
                                    <strong style="font-size:12px;">${esc(a.title)}</strong>
                                    <div class="divi-sub">${esc(a.detail)}</div>
                                </div>
                            </div>
                        `).join("")}
                    </div>`}
            </div>
        </div>
    `;
}

// ─── MAIN SUITE RENDERER ─────────────────────────────────────────────────────

export function renderDividendIntelligenceSuite(containerId = "dividend-intelligence-suite-container") {
    const container = document.getElementById(containerId);
    if (!container) return;
    divUiState.containerId = containerId;

    const { ports, chosen } = resolvePortfolioTarget();
    const activeAllocations = (divUiState.customAllocations && Object.keys(divUiState.customAllocations).length > 0)
        ? divUiState.customAllocations
        : chosen.allocations;

    const intel = buildComprehensiveDividendIntelligence(activeAllocations, {
        portfolioCapital: divUiState.initialInvestmentZar,
        taxAssumptions: divUiState.taxAssumptions
    });
    const forecast = forecastPortfolioIncome({
        initialInvestmentZar: divUiState.initialInvestmentZar,
        monthlyContributionZar: divUiState.monthlyContributionZar,
        allocations: activeAllocations,
        reinvestDistributions: divUiState.reinvestDistributions,
        investmentPeriodYears: divUiState.investmentPeriodYears,
        capitalGrowthPct: divUiState.capitalGrowthPct,
        distributionGrowthPct: divUiState.distributionGrowthPct,
        taxAssumptions: divUiState.taxAssumptions
    });

    if (intel.isEmpty) {
        container.innerHTML = `<div class="glass-box divi-shell"><p style="margin:0;color:var(--text-secondary);">Select or build an ETF portfolio to activate Dividend &amp; Income Intelligence.</p></div>`;
        return;
    }

    const tabs = [
        { id: "dashboard",  label: "Portfolio Income Dashboard", icon: "bar-chart-3" },
        { id: "forecaster", label: "Income Forecaster (1–20Y)",  icon: "trending-up" },
        { id: "calendar",   label: `Dividend Calendar (${intel.calendar.upcomingEvents.length})`, icon: "calendar" },
        { id: "analysis",   label: "Tracking & Yield Analysis",  icon: "layers" },
        { id: "tax_alerts", label: `Tax & Alerts (${intel.alerts.length})`, icon: "shield-check" }
    ];

    let bodyHtml = "";
    if (divUiState.activeTab === "forecaster") bodyHtml = renderForecasterTab(intel, forecast, activeAllocations);
    else if (divUiState.activeTab === "calendar") bodyHtml = renderCalendarTab(intel);
    else if (divUiState.activeTab === "analysis") bodyHtml = renderAnalysisTab(intel);
    else if (divUiState.activeTab === "tax_alerts") bodyHtml = renderTaxAlertsTab(intel);
    else bodyHtml = renderDashboardTab(intel, forecast);

    container.innerHTML = `
        <div class="glass-box divi-shell" id="dividend-intelligence-platform">
            <div class="divi-header">
                <div style="display:flex;align-items:center;gap:12px;">
                    <div class="divi-icon"><i data-lucide="coins" style="width:20px;height:20px;"></i></div>
                    <div>
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                            <h3 style="margin:0;font-size:17px;font-weight:800;">Dividend &amp; Income Intelligence Platform</h3>
                            <span class="divi-badge">${esc(chosen.source.toUpperCase())}</span>
                        </div>
                        <span style="font-size:11.5px;color:var(--text-muted);">
                            JSE ETF Distribution Tracking, Component Tax Analysis, Interactive Calendar, 1–20Y DRIP Forecaster &amp; Payout Alerts
                        </span>
                    </div>
                </div>

                <div class="divi-top-controls">
                    <button type="button" id="divi-portfolio-switcher-pill" class="pcs-quick-pill active" style="--pcol:${chosen.source === 'tfsa' ? '#2ec282' : '#d4a84b'};" title="Click or press Alt+P to switch active portfolio">
                        <span class="pcs-qp-dot" style="background:${chosen.source === 'tfsa' ? '#2ec282' : '#d4a84b'};"></span>
                        <span class="pcs-qp-name">${esc(chosen.name)}</span>
                        <span class="pcs-qp-tag">${esc(String(chosen.source || "STD").toUpperCase())}</span>
                        <span style="font-size: 9.5px; opacity: 0.75; margin-left: 2px;">Switch Alt+P</span>
                    </button>
                    <div style="display:inline-flex;align-items:center;gap:5px;">
                        <span style="font-size:10px;font-weight:700;color:var(--text-muted);text-transform:uppercase;">Capital ZAR</span>
                        <input id="divi-top-capital" type="number" class="divi-input" style="width:110px;" min="1000" step="25000" value="${divUiState.initialInvestmentZar}" />
                    </div>
                </div>
            </div>

            <div class="divi-tabs" role="tablist">
                ${tabs.map(t => `
                    <button type="button" class="divi-tab-btn ${divUiState.activeTab === t.id ? 'active' : ''}" data-divi-tab="${t.id}" role="tab">
                        <i data-lucide="${t.icon}" style="width:13px;height:13px;"></i> ${esc(t.label)}
                    </button>
                `).join("")}
            </div>

            <div class="divi-body">${bodyHtml}</div>

            <div class="divi-footer">
                <i data-lucide="info" style="width:14px;height:14px;color:#fbbf24;flex-shrink:0;"></i>
                <span>${esc(DIVIDEND_TAX_DISCLAIMER)}</span>
            </div>
        </div>
    `;

    bindDiviEvents(container, activeAllocations);
    if (divUiState.activeTab === "dashboard") renderDashboardCharts(intel, forecast);
    if (divUiState.activeTab === "forecaster") renderForecasterChart(forecast);
    if (typeof window !== "undefined" && window.lucide && window.lucide.createIcons) {
        window.lucide.createIcons();
    }
}

function bindDiviEvents(container, activeAllocations) {
    const rerender = () => renderDividendIntelligenceSuite(divUiState.containerId);

    const switchPill = container.querySelector("#divi-portfolio-switcher-pill");
    if (switchPill) {
        switchPill.addEventListener("click", () => {
            if (typeof window !== "undefined" && typeof window.openPortfolioSwitcherModal === "function") {
                window.openPortfolioSwitcherModal("all");
            }
        });
    }

    const topCap = container.querySelector("#divi-top-capital");
    if (topCap) topCap.addEventListener("change", e => {
        const v = Number(e.target.value);
        if (Number.isFinite(v) && v >= 1000) { divUiState.initialInvestmentZar = v; rerender(); }
    });

    container.querySelectorAll("[data-divi-tab]").forEach(btn => {
        btn.addEventListener("click", () => { divUiState.activeTab = btn.getAttribute("data-divi-tab"); rerender(); });
    });

    // Forecaster bindings
    const bindNum = (sel, key, min, max) => {
        const el = container.querySelector(sel);
        if (el) el.addEventListener("change", e => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) { divUiState[key] = Math.max(min, Math.min(max, v)); rerender(); }
        });
    };
    bindNum("#divi-init-cap", "initialInvestmentZar", 1000, 100000000);
    bindNum("#divi-monthly-contrib", "monthlyContributionZar", 0, 5000000);
    bindNum("#divi-cap-growth", "capitalGrowthPct", 0, 20);
    bindNum("#divi-dist-growth", "distributionGrowthPct", 0, 20);

    const perSel = container.querySelector("#divi-period-years");
    if (perSel) perSel.addEventListener("change", e => { divUiState.investmentPeriodYears = Number(e.target.value) || 20; rerender(); });

    const dripSel = container.querySelector("#divi-drip-select");
    if (dripSel) dripSel.addEventListener("change", e => { divUiState.reinvestDistributions = e.target.value === "true"; rerender(); });

    // Forecaster ETF allocation overrides
    container.querySelectorAll(".divi-fc-alloc-input").forEach(inp => {
        inp.addEventListener("change", e => {
            const t = e.target.getAttribute("data-fc-ticker");
            const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
            divUiState.customAllocations = { ...(activeAllocations || {}), [t]: val };
            rerender();
        });
    });

    const addEtfSel = container.querySelector("#divi-fc-add-etf");
    if (addEtfSel) {
        addEtfSel.addEventListener("change", e => {
            const t = e.target.value;
            if (!t) return;
            const next = { ...(activeAllocations || {}) };
            if (next[t] === undefined) next[t] = 15;
            divUiState.customAllocations = next;
            rerender();
        });
    }

    container.querySelectorAll(".divi-fc-del-etf").forEach(btn => {
        btn.addEventListener("click", () => {
            const t = btn.getAttribute("data-fc-del");
            const next = { ...(activeAllocations || {}) };
            if (Object.keys(next).length <= 1) return;
            delete next[t];
            divUiState.customAllocations = next;
            rerender();
        });
    });

    const normBtn = container.querySelector("#divi-fc-normalize");
    if (normBtn) {
        normBtn.addEventListener("click", () => {
            const entries = Object.entries(activeAllocations || {});
            const sum = entries.reduce((s, [, w]) => s + (Number(w) || 0), 0);
            if (sum <= 0 || entries.length === 0) return;
            const next = {};
            let run = 0;
            entries.forEach(([t, w], idx) => {
                if (idx === entries.length - 1) next[t] = +(100 - run).toFixed(1);
                else { const v = +((Number(w) / sum) * 100).toFixed(1); next[t] = v; run += v; }
            });
            divUiState.customAllocations = next;
            rerender();
        });
    }

    const resetAllocBtn = container.querySelector("#divi-fc-reset-alloc");
    if (resetAllocBtn) {
        resetAllocBtn.addEventListener("click", () => { divUiState.customAllocations = null; rerender(); });
    }

    // Calendar month filter
    container.querySelectorAll("[data-cal-month]").forEach(btn => {
        btn.addEventListener("click", () => { divUiState.calendarMonthFilter = btn.getAttribute("data-cal-month"); rerender(); });
    });

    // Tax presets & custom inputs
    container.querySelectorAll("[data-tax-preset]").forEach(btn => {
        btn.addEventListener("click", () => {
            const key = btn.getAttribute("data-tax-preset");
            const p = TAX_WRAPPER_PRESETS[key];
            if (p) {
                divUiState.taxAssumptions = { accountType: key, ...p };
                rerender();
            }
        });
    });

    const bindTax = (sel, key) => {
        const el = container.querySelector(sel);
        if (el) el.addEventListener("change", e => {
            const v = Number(e.target.value);
            if (Number.isFinite(v) && v >= 0) {
                divUiState.taxAssumptions = { ...divUiState.taxAssumptions, accountType: "custom", [key]: v };
                rerender();
            }
        });
    };
    bindTax("#divi-tax-dwt", "dwtRatePct");
    bindTax("#divi-tax-marginal", "marginalIncomeTaxPct");
    bindTax("#divi-tax-exempt", "interestExemptionZar");
    bindTax("#divi-tax-foreign", "foreignWhtRatePct");
}

if (typeof subscribe === "function") {
    try {
        subscribe("activeUserPortfolio", () => {
            divUiState.customAllocations = null;
            if (typeof document !== "undefined" && document.getElementById(divUiState.containerId)) {
                renderDividendIntelligenceSuite(divUiState.containerId);
            }
        });
    } catch (_) {}
}

if (typeof window !== "undefined") {
    window.renderDividendIntelligenceSuite = renderDividendIntelligenceSuite;
}
