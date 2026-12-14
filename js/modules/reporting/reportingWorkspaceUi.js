/**
 * js/modules/reporting/reportingWorkspaceUi.js
 * Prompt 10 — Centralised Institutional Investment Reporting Studio UI
 *
 * Allows users to configure, preview, save, print/download PDF, and export multi-sheet Excel
 * across all 6 institutional report types:
 *  1. ETF Research Report
 *  2. Portfolio Performance Report
 *  3. Portfolio Health Report
 *  4. Portfolio Optimisation Report
 *  5. Dividend Income Report
 *  6. Executive Monthly Report
 */

import {
    REPORT_TYPES,
    generateInvestmentReport
} from "./investmentReportingEngine.js";
import {
    exportReportToPdf,
    exportReportToExcel,
    getSavedReports,
    saveReportSnapshot,
    deleteSavedReport
} from "./reportExporter.js";
import { OPTIMIZATION_MODELS } from "../portfolioOptimizationEngine.js";
import { PORTFOLIO_TEMPLATES, resolveUniverseEtfs } from "../tracker/portfolioAnalyticsEngine.js";
import { state } from "../../core/state.js";
import { escapeHtml } from "../../core/utils.js";

const studioState = {
    viewMode: "generator", // generator | archive
    reportType: "portfolio_performance",
    selectedTicker: "STX40",
    selectedModel: "max_sharpe",
    selectedPortfolioKey: "active",
    reportingPeriod: `Trailing 12 Months (${new Date().toLocaleDateString("en-ZA", { month: "short", year: "numeric" })})`,
    portfolioValue: 250000,
    monthlyContribution: 4000,
    currentReport: null,
    toastMessage: "",
    charts: {}
};

function destroyStudioCharts() {
    Object.values(studioState.charts).forEach(ch => {
        try { ch.destroy(); } catch (_) {}
    });
    studioState.charts = {};
}

function getPortfolioChoices() {
    const choices = [
        {
            key: "active",
            label: "Active Workspace Portfolio",
            allocations: (state?.customAllocations && Object.keys(state.customAllocations).length > 0)
                ? state.customAllocations
                : PORTFOLIO_TEMPLATES.retirement.targetAllocations
        }
    ];
    const saved = Array.isArray(state?.userPortfolios) ? state.userPortfolios : [];
    saved.forEach(p => {
        const pid = String(p.portfolio_id || p.id || "");
        if (pid) {
            choices.push({
                key: `user:${pid}`,
                label: `Saved: ${p.portfolio_name || p.name || pid}`,
                allocations: (p.allocations && Object.keys(p.allocations).length > 0)
                    ? p.allocations
                    : PORTFOLIO_TEMPLATES.growth.targetAllocations
            });
        }
    });
    Object.values(PORTFOLIO_TEMPLATES).forEach(tpl => {
        choices.push({
            key: `tpl:${tpl.id}`,
            label: `Template: ${tpl.label}`,
            allocations: tpl.targetAllocations
        });
    });
    return choices;
}

function buildCurrentReport() {
    const catalog = resolveUniverseEtfs();
    const choices = getPortfolioChoices();
    const chosen = choices.find(c => c.key === studioState.selectedPortfolioKey) || choices[0];
    const txs = (typeof window !== "undefined" && Array.isArray(window.trackerTransactions)) ? window.trackerTransactions : [];
    const cash = (typeof window !== "undefined" && Array.isArray(window.trackerCashLedger)) ? window.trackerCashLedger : [];

    studioState.currentReport = generateInvestmentReport(studioState.reportType, {
        ticker: studioState.selectedTicker,
        modelId: studioState.selectedModel,
        portfolioName: chosen.label.replace(/^(Saved:|Template:)\s*/, ""),
        allocations: chosen.allocations,
        portfolioValue: studioState.portfolioValue,
        monthlyContribution: studioState.monthlyContribution,
        reportingPeriod: studioState.reportingPeriod,
        transactions: studioState.selectedPortfolioKey === "active" ? txs : [],
        cashLedger: studioState.selectedPortfolioKey === "active" ? cash : [],
        etfUniverse: catalog
    });
    return studioState.currentReport;
}

export function renderInvestmentReportingWorkspace(containerId = "reports-workspace-container", preset = null) {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (preset && typeof preset === "object") {
        if (preset.reportType && REPORT_TYPES[preset.reportType]) studioState.reportType = preset.reportType;
        if (preset.ticker) studioState.selectedTicker = String(preset.ticker).toUpperCase();
        if (preset.modelId) studioState.selectedModel = preset.modelId;
        if (preset.portfolioValue) studioState.portfolioValue = Number(preset.portfolioValue) || 250000;
        studioState.viewMode = "generator";
        studioState.currentReport = null;
    }

    const catalog = resolveUniverseEtfs();
    const portfolioChoices = getPortfolioChoices();
    const savedList = getSavedReports();
    const report = studioState.currentReport || buildCurrentReport();
    const m = report.metadata || {};
    const exec = report.executiveSummary || {};

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 16px; width: 100%; box-sizing: border-box;">
            <!-- Header Masthead -->
            <div class="glass-box" style="padding: 18px 20px; border-radius: 12px; border: 1px solid rgba(0, 242, 254, 0.25); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
                <div style="display: flex; align-items: center; gap: 12px;">
                    <div style="width: 42px; height: 42px; border-radius: 10px; background: rgba(0, 242, 254, 0.14); border: 1px solid rgba(0, 242, 254, 0.35); display: flex; align-items: center; justify-content: center;">
                        <i data-lucide="file-bar-chart-2" style="width: 22px; height: 22px; color: var(--accent);"></i>
                    </div>
                    <div>
                        <h2 style="margin: 0; font-size: 18px; font-weight: 800; color: var(--text-primary); display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                            Professional Investment Reporting Studio
                            <span style="font-size: 10px; font-weight: 800; padding: 2px 9px; border-radius: 999px; background: rgba(16,185,129,0.16); color: #34d399; border: 1px solid rgba(16,185,129,0.35);">6 Institutional Formats · PDF &amp; Multi-Sheet Excel</span>
                        </h2>
                        <span style="font-size: 11.5px; color: var(--text-muted);">Generate publication-grade ETF Research, Performance, Health, Optimisation, Dividend Income &amp; Executive Monthly reports.</span>
                    </div>
                </div>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    <button type="button" id="rpt-mode-generator" style="padding: 7px 14px; border-radius: 7px; font-size: 11.5px; font-weight: 700; cursor: pointer; border: 1px solid ${studioState.viewMode === 'generator' ? 'var(--accent)' : 'var(--border-color)'}; background: ${studioState.viewMode === 'generator' ? 'rgba(0,242,254,0.14)' : 'rgba(255,255,255,0.03)'}; color: ${studioState.viewMode === 'generator' ? 'var(--accent)' : 'var(--text-secondary)'};">
                        Report Studio
                    </button>
                    <button type="button" id="rpt-mode-archive" style="padding: 7px 14px; border-radius: 7px; font-size: 11.5px; font-weight: 700; cursor: pointer; border: 1px solid ${studioState.viewMode === 'archive' ? '#a855f7' : 'var(--border-color)'}; background: ${studioState.viewMode === 'archive' ? 'rgba(168,85,247,0.16)' : 'rgba(255,255,255,0.03)'}; color: ${studioState.viewMode === 'archive' ? '#c084fc' : 'var(--text-secondary)'};">
                        Saved Reports (${savedList.length})
                    </button>
                </div>
            </div>

            ${studioState.toastMessage ? `
                <div style="padding: 10px 14px; border-radius: 8px; background: rgba(16,185,129,0.14); border: 1px solid rgba(16,185,129,0.4); color: #34d399; font-size: 11.5px; font-weight: 700;">
                    ${escapeHtml(studioState.toastMessage)}
                </div>
            ` : ""}

            ${studioState.viewMode === "archive" ? renderSavedArchiveHtml(savedList) : `
                <!-- 6 Report Type Selector Cards -->
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 10px;">
                    ${Object.values(REPORT_TYPES).map(rt => {
                        const on = studioState.reportType === rt.id;
                        return `<button type="button" class="rpt-type-card" data-rtype="${rt.id}" style="text-align: left; padding: 12px 14px; border-radius: 10px; cursor: pointer; border: 1px solid ${on ? rt.color : 'var(--border-color)'}; background: ${on ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.02)'}; transition: all 0.15s; display: flex; flex-direction: column; gap: 4px;">
                            <div style="display: flex; justify-content: space-between; align-items: center;">
                                <span style="font-size: 12px; font-weight: 800; color: ${on ? rt.color : 'var(--text-primary)'}; display: inline-flex; align-items: center; gap: 6px;">
                                    <i data-lucide="${rt.icon}" style="width: 14px; height: 14px; color: ${rt.color};"></i>
                                    ${escapeHtml(rt.name)}
                                </span>
                            </div>
                            <span style="font-size: 9.5px; font-weight: 700; color: ${rt.color}; text-transform: uppercase; letter-spacing: 0.4px;">${escapeHtml(rt.category)}</span>
                            <span style="font-size: 10.5px; color: var(--text-muted); line-height: 1.35;">${escapeHtml(rt.description)}</span>
                        </button>`;
                    }).join("")}
                </div>

                <!-- Dynamic Configurator & Export Action Bar -->
                <div class="glass-box" style="padding: 14px 16px; border-radius: 10px; border: 1px solid var(--border-color); display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; justify-content: space-between;">
                    <div style="display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end; flex: 1;">
                        ${studioState.reportType === "etf_research" ? `
                            <div style="min-width: 210px;">
                                <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 3px;">Subject JSE ETF</label>
                                <select id="rpt-etf-select" style="width: 100%; padding: 7px 8px; font-size: 11.5px; border-radius: 6px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary);">
                                    ${catalog.slice().sort((a, b) => String(a.ticker).localeCompare(String(b.ticker))).map(e => `<option value="${escapeHtml(e.ticker)}" ${studioState.selectedTicker === e.ticker ? "selected" : ""}>${escapeHtml(e.ticker)} — ${escapeHtml(e.name || e.ticker)}</option>`).join("")}
                                </select>
                            </div>
                        ` : `
                            <div style="min-width: 210px;">
                                <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 3px;">Target Portfolio</label>
                                <select id="rpt-port-select" style="width: 100%; padding: 7px 8px; font-size: 11.5px; border-radius: 6px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary);">
                                    ${portfolioChoices.map(p => `<option value="${escapeHtml(p.key)}" ${studioState.selectedPortfolioKey === p.key ? "selected" : ""}>${escapeHtml(p.label)}</option>`).join("")}
                                </select>
                            </div>
                            <div style="width: 135px;">
                                <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 3px;">Capital (ZAR)</label>
                                <input type="number" id="rpt-port-val" min="1000" step="25000" value="${studioState.portfolioValue}" style="width: 100%; padding: 6.5px 8px; font-size: 11.5px; border-radius: 6px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary); box-sizing: border-box;">
                            </div>
                        `}
                        ${studioState.reportType === "portfolio_optimisation" ? `
                            <div style="min-width: 190px;">
                                <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 3px;">Optimisation Model</label>
                                <select id="rpt-model-select" style="width: 100%; padding: 7px 8px; font-size: 11.5px; border-radius: 6px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary);">
                                    ${OPTIMIZATION_MODELS.map(mod => `<option value="${mod.id}" ${studioState.selectedModel === mod.id ? "selected" : ""}>${escapeHtml(mod.name)}</option>`).join("")}
                                </select>
                            </div>
                        ` : ""}
                        <div style="min-width: 185px;">
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 3px;">Reporting Period</label>
                            <select id="rpt-period-select" style="width: 100%; padding: 7px 8px; font-size: 11.5px; border-radius: 6px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary);">
                                ${[
                                    `Monthly (${new Date().toLocaleDateString("en-ZA", { month: "long", year: "numeric" })})`,
                                    `Quarterly (Q4 ${new Date().getFullYear()})`,
                                    `Year-to-Date (YTD ${new Date().getFullYear()})`,
                                    `Trailing 12 Months (${new Date().toLocaleDateString("en-ZA", { month: "short", year: "numeric" })})`,
                                    "Trailing 3 Years",
                                    "Trailing 5 Years"
                                ].map(p => `<option value="${escapeHtml(p)}" ${studioState.reportingPeriod === p ? "selected" : ""}>${escapeHtml(p)}</option>`).join("")}
                            </select>
                        </div>
                        <button type="button" id="rpt-btn-generate" style="padding: 8px 14px; border-radius: 7px; font-size: 11.5px; font-weight: 800; border: none; cursor: pointer; background: linear-gradient(135deg, #00f2fe, #4facfe); color: #000;">
                            Regenerate Report
                        </button>
                    </div>

                    <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                        <button type="button" id="rpt-btn-save" style="padding: 8px 13px; border-radius: 7px; font-size: 11.5px; font-weight: 700; cursor: pointer; background: rgba(168,85,247,0.16); border: 1px solid rgba(168,85,247,0.4); color: #c084fc; display: inline-flex; align-items: center; gap: 6px;">
                            <i data-lucide="bookmark-check" style="width: 13px; height: 13px;"></i> Save Report
                        </button>
                        <button type="button" id="rpt-btn-excel" style="padding: 8px 13px; border-radius: 7px; font-size: 11.5px; font-weight: 700; cursor: pointer; background: rgba(16,185,129,0.16); border: 1px solid rgba(16,185,129,0.4); color: #34d399; display: inline-flex; align-items: center; gap: 6px;">
                            <i data-lucide="file-spreadsheet" style="width: 13px; height: 13px;"></i> Export Excel (.xls)
                        </button>
                        <button type="button" id="rpt-btn-pdf" style="padding: 8px 15px; border-radius: 7px; font-size: 11.5px; font-weight: 800; border: none; cursor: pointer; background: linear-gradient(135deg, #10b981, #059669); color: #fff; display: inline-flex; align-items: center; gap: 6px;">
                            <i data-lucide="printer" style="width: 13px; height: 13px;"></i> Download PDF
                        </button>
                    </div>
                </div>

                <!-- Live Institutional Research Preview Sheet -->
                <div class="glass-box" id="rpt-live-preview-sheet" style="padding: 22px 24px; border-radius: 12px; border: 1px solid var(--border-color); background: rgba(9, 14, 26, 0.78);">
                    <!-- Branded Report Cover Banner -->
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 14px; padding-bottom: 14px; border-bottom: 2px solid rgba(0,242,254,0.35); margin-bottom: 16px;">
                        <div>
                            <div style="font-size: 10px; font-weight: 800; letter-spacing: 1.4px; text-transform: uppercase; color: var(--accent); margin-bottom: 4px;">
                                ${escapeHtml(m.branding?.platformName || "JSE ETF Analyzer")} · ${escapeHtml(m.branding?.division || "")}
                            </div>
                            <h3 style="margin: 0 0 4px; font-size: 20px; font-weight: 800; color: var(--text-primary);">${escapeHtml(m.title || "")}</h3>
                            <div style="font-size: 11.5px; color: var(--text-secondary);">${escapeHtml(m.subtitle || "")}</div>
                        </div>
                        <div style="text-align: right; font-size: 10.5px; color: var(--text-muted); line-height: 1.6;">
                            <div><strong style="color: var(--text-primary);">Report ID:</strong> ${escapeHtml(m.reportId || "")}</div>
                            <div><strong style="color: var(--text-primary);">Generated:</strong> ${escapeHtml(m.generatedDateLabel || "")}</div>
                            <div><strong style="color: var(--text-primary);">Period:</strong> ${escapeHtml(m.reportingPeriod || "")}</div>
                        </div>
                    </div>

                    <!-- Executive Summary -->
                    <div style="background: rgba(0,242,254,0.05); border: 1px solid rgba(0,242,254,0.22); border-left: 4px solid var(--accent); border-radius: 8px; padding: 14px 16px; margin-bottom: 18px;">
                        <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; color: var(--accent); margin-bottom: 5px;">
                            Executive Summary — ${escapeHtml(exec.headline || "")}
                        </div>
                        <p style="margin: 0 0 12px; font-size: 12px; color: var(--text-secondary); line-height: 1.55;">${escapeHtml(exec.narrative || "")}</p>
                        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(155px, 1fr)); gap: 8px;">
                            ${(exec.kpis || []).map(k => `
                                <div style="background: rgba(0,0,0,0.28); border: 1px solid var(--border-color); border-radius: 7px; padding: 9px 11px;">
                                    <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">${escapeHtml(k.label)}</div>
                                    <div style="font-size: 14.5px; font-weight: 800; color: var(--text-primary); margin: 3px 0 1px;">${escapeHtml(k.value)}</div>
                                    <div style="font-size: 10px; color: var(--text-secondary);">${escapeHtml(k.sub || "")}</div>
                                </div>
                            `).join("")}
                        </div>
                    </div>

                    <!-- Structured Report Sections + Interactive Charts -->
                    ${(report.sections || []).map(sec => `
                        <div style="margin-bottom: 20px;">
                            <h4 style="margin: 0 0 10px; font-size: 13px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.4px; border-bottom: 1px solid var(--border-color); padding-bottom: 6px;">
                                ${escapeHtml(sec.title)}
                            </h4>
                            ${sec.type === "kv" ? `
                                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 8px 16px; background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px;">
                                    ${(sec.items || []).map(it => `
                                        <div style="border-bottom: 1px solid rgba(255,255,255,0.05); padding-bottom: 5px;">
                                            <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">${escapeHtml(it.label)}</div>
                                            <div style="font-size: 11.5px; font-weight: 600; color: var(--text-primary); margin-top: 2px;">${escapeHtml(it.value)}</div>
                                        </div>
                                    `).join("")}
                                </div>
                            ` : `
                                <div style="overflow-x: auto;">
                                    <table class="etf-registry-table" style="width: 100%; border-collapse: collapse; font-size: 11px;">
                                        <thead><tr>${(sec.headers || []).map(h => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>
                                        <tbody>
                                            ${(sec.rows || []).map(r => `<tr>${r.map(c => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`).join("")}
                                        </tbody>
                                    </table>
                                </div>
                            `}
                            ${sec.chart ? `
                                <div style="margin-top: 12px; background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px;">
                                    <div style="font-size: 11px; font-weight: 700; color: var(--text-secondary); margin-bottom: 6px;">${escapeHtml(sec.chart.title || "")}</div>
                                    <div style="height: 215px; position: relative;"><canvas id="${escapeHtml(sec.chart.id)}"></canvas></div>
                                </div>
                            ` : ""}
                        </div>
                    `).join("")}

                    <!-- Methodology, Data Sources & FAIS / CISCA Investment Disclaimer -->
                    <div style="background: rgba(255,255,255,0.025); border: 1px solid var(--border-color); border-radius: 8px; padding: 14px 16px; font-size: 10.5px; color: var(--text-secondary); line-height: 1.55;">
                        <div style="margin-bottom: 6px;"><strong style="color: var(--text-primary);">Methodology:</strong> ${escapeHtml(m.methodology || "")}</div>
                        <div style="margin-bottom: 8px;"><strong style="color: var(--text-primary);">Data Sources &amp; Provenance:</strong> ${escapeHtml((m.dataSources || []).join(" · "))}</div>
                        <div style="padding-top: 8px; border-top: 1px solid var(--border-color); font-size: 10px; color: var(--text-muted);">${escapeHtml(m.disclaimer || "")}</div>
                    </div>
                </div>
            `}
        </div>
    `;

    // Wire mode switchers
    container.querySelector("#rpt-mode-generator")?.addEventListener("click", () => {
        studioState.viewMode = "generator";
        studioState.toastMessage = "";
        renderInvestmentReportingWorkspace(containerId);
    });
    container.querySelector("#rpt-mode-archive")?.addEventListener("click", () => {
        studioState.viewMode = "archive";
        studioState.toastMessage = "";
        renderInvestmentReportingWorkspace(containerId);
    });

    if (studioState.viewMode === "archive") {
        wireArchiveEvents(container, containerId);
    } else {
        wireGeneratorEvents(container, containerId, report);
        renderPreviewCharts(container, report);
    }

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}

function renderSavedArchiveHtml(savedList) {
    if (!savedList || savedList.length === 0) {
        return `<div class="glass-box" style="padding: 36px; border-radius: 12px; text-align: center; color: var(--text-muted); font-size: 12px;">
            No reports saved yet. Generate any institutional report in the <strong>Report Studio</strong> and click <strong>Save Report</strong> to archive it securely in your encrypted vault.
        </div>`;
    }
    return `
        <div class="glass-box" style="padding: 16px; border-radius: 12px; overflow-x: auto;">
            <table class="etf-registry-table" style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
                <thead>
                    <tr>
                        <th>Saved At</th>
                        <th>Report Type</th>
                        <th>Title</th>
                        <th>Period</th>
                        <th style="text-align: right;">Actions</th>
                    </tr>
                </thead>
                <tbody>
                    ${savedList.map(item => `
                        <tr>
                            <td>${escapeHtml(new Date(item.savedAt).toLocaleString("en-ZA"))}</td>
                            <td><span style="font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 999px; background: rgba(0,242,254,0.12); color: var(--accent);">${escapeHtml(item.reportTypeLabel || item.reportType)}</span></td>
                            <td style="font-weight: 700; color: var(--text-primary);">${escapeHtml(item.title)}</td>
                            <td>${escapeHtml(item.reportingPeriod || "-")}</td>
                            <td style="text-align: right; white-space: nowrap;">
                                <button type="button" class="rpt-arc-open" data-id="${escapeHtml(item.id)}" style="padding: 4px 8px; font-size: 10.5px; font-weight: 700; border-radius: 5px; background: rgba(0,242,254,0.12); border: 1px solid rgba(0,242,254,0.35); color: var(--accent); cursor: pointer;">Open</button>
                                <button type="button" class="rpt-arc-pdf" data-id="${escapeHtml(item.id)}" style="padding: 4px 8px; font-size: 10.5px; font-weight: 700; border-radius: 5px; background: rgba(16,185,129,0.14); border: 1px solid rgba(16,185,129,0.35); color: #34d399; cursor: pointer;">PDF</button>
                                <button type="button" class="rpt-arc-xls" data-id="${escapeHtml(item.id)}" style="padding: 4px 8px; font-size: 10.5px; font-weight: 700; border-radius: 5px; background: rgba(56,189,248,0.14); border: 1px solid rgba(56,189,248,0.35); color: #38bdf8; cursor: pointer;">Excel</button>
                                <button type="button" class="rpt-arc-del" data-id="${escapeHtml(item.id)}" style="padding: 4px 8px; font-size: 10.5px; font-weight: 700; border-radius: 5px; background: rgba(239,68,68,0.14); border: 1px solid rgba(239,68,68,0.35); color: #f87171; cursor: pointer;">Delete</button>
                            </td>
                        </tr>
                    `).join("")}
                </tbody>
            </table>
        </div>
    `;
}

function wireGeneratorEvents(container, containerId, report) {
    container.querySelectorAll(".rpt-type-card").forEach(btn => {
        btn.addEventListener("click", () => {
            studioState.reportType = btn.dataset.rtype;
            studioState.toastMessage = "";
            buildCurrentReport();
            renderInvestmentReportingWorkspace(containerId);
        });
    });

    container.querySelector("#rpt-etf-select")?.addEventListener("change", (e) => {
        studioState.selectedTicker = e.target.value;
        buildCurrentReport();
        renderInvestmentReportingWorkspace(containerId);
    });
    container.querySelector("#rpt-port-select")?.addEventListener("change", (e) => {
        studioState.selectedPortfolioKey = e.target.value;
        buildCurrentReport();
        renderInvestmentReportingWorkspace(containerId);
    });
    container.querySelector("#rpt-port-val")?.addEventListener("change", (e) => {
        studioState.portfolioValue = Math.max(1000, Number(e.target.value) || 250000);
        buildCurrentReport();
        renderInvestmentReportingWorkspace(containerId);
    });
    container.querySelector("#rpt-model-select")?.addEventListener("change", (e) => {
        studioState.selectedModel = e.target.value;
        buildCurrentReport();
        renderInvestmentReportingWorkspace(containerId);
    });
    container.querySelector("#rpt-period-select")?.addEventListener("change", (e) => {
        studioState.reportingPeriod = e.target.value;
        buildCurrentReport();
        renderInvestmentReportingWorkspace(containerId);
    });
    container.querySelector("#rpt-btn-generate")?.addEventListener("click", () => {
        studioState.toastMessage = `Regenerated ${REPORT_TYPES[studioState.reportType]?.name || "Report"} with latest live data.`;
        buildCurrentReport();
        renderInvestmentReportingWorkspace(containerId);
    });

    container.querySelector("#rpt-btn-save")?.addEventListener("click", () => {
        saveReportSnapshot(report);
        studioState.toastMessage = `Saved "${report.metadata?.title}" (${report.metadata?.reportId}) to your encrypted Saved Reports Vault.`;
        renderInvestmentReportingWorkspace(containerId);
    });
    container.querySelector("#rpt-btn-excel")?.addEventListener("click", () => {
        exportReportToExcel(report);
        studioState.toastMessage = `Exported multi-worksheet Excel workbook (${(report.excelSheets?.length || 0) + 1} sheets).`;
        renderInvestmentReportingWorkspace(containerId);
    });
    container.querySelector("#rpt-btn-pdf")?.addEventListener("click", () => {
        exportReportToPdf(report);
        studioState.toastMessage = `Opened print-ready A4 PDF report (${report.metadata?.reportId}).`;
        renderInvestmentReportingWorkspace(containerId);
    });
}

function wireArchiveEvents(container, containerId) {
    const list = getSavedReports();
    const find = (id) => list.find(x => x.id === id);

    container.querySelectorAll(".rpt-arc-open").forEach(btn => btn.addEventListener("click", () => {
        const hit = find(btn.dataset.id);
        if (hit && hit.report) {
            studioState.currentReport = hit.report;
            studioState.reportType = hit.reportType || studioState.reportType;
            studioState.viewMode = "generator";
            studioState.toastMessage = `Loaded archived report ${hit.id}.`;
            renderInvestmentReportingWorkspace(containerId);
        }
    }));
    container.querySelectorAll(".rpt-arc-pdf").forEach(btn => btn.addEventListener("click", () => {
        const hit = find(btn.dataset.id);
        if (hit?.report) exportReportToPdf(hit.report);
    }));
    container.querySelectorAll(".rpt-arc-xls").forEach(btn => btn.addEventListener("click", () => {
        const hit = find(btn.dataset.id);
        if (hit?.report) exportReportToExcel(hit.report);
    }));
    container.querySelectorAll(".rpt-arc-del").forEach(btn => btn.addEventListener("click", () => {
        deleteSavedReport(btn.dataset.id);
        renderInvestmentReportingWorkspace(containerId);
    }));
}

function renderPreviewCharts(container, report) {
    if (typeof Chart === "undefined") return;
    destroyStudioCharts();
    (report.sections || []).forEach(sec => {
        if (!sec.chart || !sec.chart.id) return;
        const canvas = container.querySelector(`#${sec.chart.id}`);
        if (!canvas) return;
        studioState.charts[sec.chart.id] = new Chart(canvas.getContext("2d"), {
            type: sec.chart.type === "bar" ? "bar" : "line",
            data: {
                labels: sec.chart.labels,
                datasets: (sec.chart.datasets || []).map((ds, i) => ({
                    label: ds.label,
                    data: ds.data,
                    borderColor: ds.color || (i === 0 ? "#00f2fe" : "#f59e0b"),
                    backgroundColor: sec.chart.type === "bar" ? (ds.color || "#00f2fe") : "rgba(0, 242, 254, 0.12)",
                    borderWidth: 2,
                    borderRadius: sec.chart.type === "bar" ? 4 : 0,
                    tension: 0.25,
                    fill: sec.chart.type !== "bar" && i === 0
                }))
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { labels: { color: "#cbd5e1", font: { size: 10.5 } } } },
                scales: {
                    x: { ticks: { color: "#94a3b8", font: { size: 10 } }, grid: { color: "rgba(255,255,255,0.05)" } },
                    y: { ticks: { color: "#94a3b8", font: { size: 10 } }, grid: { color: "rgba(255,255,255,0.06)" } }
                }
            }
        });
    });
}

if (typeof window !== "undefined") {
    window.renderInvestmentReportingWorkspace = renderInvestmentReportingWorkspace;
}
