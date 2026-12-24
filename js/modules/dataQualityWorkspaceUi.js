/**
 * js/modules/dataQualityWorkspaceUi.js
 * Central Data Intelligence & Quality Centre — Full Workspace UI
 *
 * Mounts inside #data-quality-workspace-container (data-quality.html / app.html)
 * OR inside the upgraded Data Quality Centre modal, offering 6 interactive tabs:
 *  1. Overview & Freshness (Health Score, 5 Freshness Cards + Stale Warnings, Cross-Module Reconciliation, Quality Chart)
 *  2. Master ETF Registry (Active, Newly Listed, Suspended, Delisted, AMETFs + Inline Admin Edit Modal)
 *  3. Validation & Exceptions (9 Automated Validation Rules + Admin Manual Correction Approval & Dismissal)
 *  4. Data Sources & Provenance (Licensing & Redistribution Governance + 6 Official Sources)
 *  5. Canonical Schema & Coverage (13-Entity Coverage Matrix + Live Canonical Record JSON Inspector)
 *  6. Audit Trail (Immutable Chronological Log + JSON / CSV Export)
 */

import { centralDataRepository } from "../core/centralDataRepository.js";
import { computeDataQualityAudit, downloadDataQualityAuditCsv } from "../core/dataQualityCentre.js";
import { refreshAllPortfolioHoldings, getHoldingsLastUpdatedMeta } from "../core/holdingsRefreshService.js";

const uiState = {
    containerId: "data-quality-workspace-container",
    activeTab: "overview",     // overview | master | validation | sources | schema | audit
    masterSearch: "",
    masterStatus: "all",
    masterType: "all",
    masterClass: "all",
    excStatus: "open",
    excSeverity: "all",
    excCheck: "all",
    schemaTicker: "STX40",
    auditSearch: "",
    auditAction: "all",
    editingTicker: null
};

let domainChartInst = null;
let schemaChartInst = null;

function esc(v) {
    return String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function fmtTs(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString("en-ZA", { year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function destroyDqCharts() {
    if (domainChartInst) { try { domainChartInst.destroy(); } catch (_) {} domainChartInst = null; }
    if (schemaChartInst) { try { schemaChartInst.destroy(); } catch (_) {} schemaChartInst = null; }
}

function statusPillHtml(status, label) {
    const map = {
        fresh:  "color:#2ec282;background:rgba(46, 194, 130,0.14);border:1px solid rgba(46, 194, 130,0.35);",
        active: "color:#2ec282;background:rgba(46, 194, 130,0.14);border:1px solid rgba(46, 194, 130,0.35);",
        new:    "color:#d4a84b;background:rgba(212, 168, 75,0.14);border:1px solid rgba(212, 168, 75,0.35);",
        warn:   "color:#fbbf24;background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.35);",
        stale:  "color:#e55661;background:rgba(229, 86, 97,0.14);border:1px solid rgba(229, 86, 97,0.35);",
        muted:  "color:var(--text-muted);background:rgba(148,163,184,0.12);border:1px solid var(--border-color);"
    };
    return `<span style="display:inline-block;font-size:9.5px;font-weight:700;padding:2px 8px;border-radius:999px;white-space:nowrap;${map[status] || map.muted}">${esc(label)}</span>`;
}

function renderOverviewTab(counts, validation, freshness, recon, audit) {
    const openExcs = validation.exceptions.filter(e => e.status === "open");
    const openCrit = openExcs.filter(e => e.severity === "critical").length;
    const openWarn = openExcs.filter(e => e.severity === "warning").length;
    const openInfo = openExcs.filter(e => e.severity === "info").length;

    const freshDomainCards = [
        { key: "prices", label: "Daily Market Prices", icon: "activity", detail: d => `Coverage: ${d.coverageStart || "—"} → ${d.coverageEnd || "—"} (${(d.recordCount || 0).toLocaleString()} pts)` },
        { key: "holdings", label: "Holdings & Weights", icon: "layers", detail: d => `Period: ${d.coveragePeriod || "Quarterly MDD"} • ${(d.recordCount || 0).toLocaleString()} rows` },
        { key: "distributions", label: "Distribution History", icon: "coins", detail: d => `${d.coveragePeriod || "2024–2027"} • ${(d.recordCount || 0).toLocaleString()} payouts` },
        { key: "sens", label: "JSE SENS Filings", icon: "newspaper", detail: d => `${d.coveragePeriod || "Rolling 12M"} • ${(d.recordCount || 0).toLocaleString()} notices` },
        { key: "macroFx", label: "FX & Macro Reference", icon: "globe", detail: d => `${d.coveragePeriod || "5Y Daily"} • USD/ZAR R${Number((typeof window !== "undefined" && window.usdZarRate) || 16.5).toFixed(4)}` }
    ];

    return `
        ${freshness.staleWarnings.length > 0 ? `
            <div style="padding:10px 14px;border-radius:8px;background:rgba(245,158,11,0.10);border:1px solid rgba(245,158,11,0.35);margin-bottom:14px;display:flex;align-items:center;gap:10px;font-size:11.5px;">
                <i data-lucide="alert-triangle" style="width:16px;height:16px;color:#fbbf24;flex-shrink:0;"></i>
                <div>
                    <strong style="color:#fbbf24;">Stale Data Warning:</strong>
                    ${freshness.staleWarnings.map(w => `${esc(w.domain.toUpperCase())} (${w.ageDays}d old vs ${w.thresholdDays}d threshold)`).join(" &bull; ")}
                </div>
            </div>
        ` : ""}

        <!-- KPI Strip -->
        <div class="divi-kpi-grid" style="margin-bottom:14px;">
            <div class="divi-kpi">
                <span>Data Quality Health</span>
                <strong style="color:#2ec282;">${validation.healthScore}%</strong>
                <small>CISCA Governance Audit: ${audit.overallScore}% (${audit.overallRating})</small>
            </div>
            <div class="divi-kpi">
                <span>Master ETF Registry</span>
                <strong style="color:var(--accent);">${counts.tradable} Tradable</strong>
                <small>${counts.total} Total (${counts.ametf} AMETFs &bull; ${counts.suspended} Susp &bull; ${counts.delisted} Delisted)</small>
            </div>
            <div class="divi-kpi">
                <span>Validation Exceptions</span>
                <strong style="color:${openCrit > 0 ? '#e55661' : '#fbbf24'};">${openCrit + openWarn} Open</strong>
                <small>${openCrit} Crit &bull; ${openWarn} Warn &bull; ${openInfo} Info &bull; ${validation.approvedCount} Approved</small>
            </div>
            <div class="divi-kpi">
                <span>Feed Freshness</span>
                <strong style="color:${freshness.staleWarnings.length === 0 ? '#2ec282' : '#fbbf24'};">${freshness.staleWarnings.length === 0 ? "All Fresh" : `${freshness.staleWarnings.length} Stale`}</strong>
                <small>Latest Price Close: ${esc(freshness.domains.prices?.lastUpdated || "—")}</small>
            </div>
            <div class="divi-kpi">
                <span>Audit Trail Events</span>
                <strong>${centralDataRepository.getAuditTrail().length}</strong>
                <small>Last Validated: ${esc(fmtTs(validation.lastValidationAt))}</small>
            </div>
        </div>

        <!-- Data Freshness Cards -->
        <div class="divi-card" style="margin-bottom:14px;">
            <div class="divi-card-title">Data Freshness, Provenance &amp; Coverage Period Monitor</div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:10px;">
                ${freshDomainCards.map(c => {
                    const d = freshness.domains[c.key] || {};
                    const st = d.status === "fresh" ? "fresh" : d.status === "aging" ? "warn" : d.status === "stale" ? "stale" : "muted";
                    const lbl = d.status === "fresh" ? "Fresh" : d.status === "aging" ? `Aging (${d.ageDays}d)` : d.status === "stale" ? `Stale (${d.ageDays}d)` : "Standby";
                    return `
                        <div style="padding:11px 12px;border-radius:8px;border:1px solid var(--border-color);background:rgba(255,255,255,0.02);display:flex;flex-direction:column;gap:4px;">
                            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                                <span style="font-size:11.5px;font-weight:700;display:inline-flex;align-items:center;gap:5px;">
                                    <i data-lucide="${c.icon}" style="width:13px;height:13px;color:var(--accent);"></i> ${c.label}
                                </span>
                                ${statusPillHtml(st, lbl)}
                            </div>
                            <div style="font-size:11px;color:var(--text-primary);">Last Update: <strong>${esc(d.lastUpdated || "—")}</strong></div>
                            <div class="divi-sub">Source: ${esc(d.source || "—")}</div>
                            <div class="divi-sub">${esc(c.detail(d))}</div>
                        </div>
                    `;
                }).join("")}
            </div>
        </div>

        <!-- Reconciliation + Domain Quality Chart -->
        <div class="divi-grid-2">
            <div class="divi-card">
                <div class="divi-card-title">Application-Wide Master ETF Count Reconciliation</div>
                <div style="overflow-x:auto;">
                    <table class="divi-table">
                        <thead><tr><th>Application Module</th><th class="num">ETF Count</th><th>Single Source Reference</th><th>Status</th></tr></thead>
                        <tbody>
                            ${recon.modules.map(m => `
                                <tr>
                                    <td><strong>${esc(m.module)}</strong></td>
                                    <td class="num" style="font-weight:800;color:var(--accent);">${m.count}</td>
                                    <td class="divi-sub">${esc(m.source)}</td>
                                    <td>${statusPillHtml(m.reconciled ? "fresh" : "stale", m.reconciled ? "Reconciled" : "Mismatch")}</td>
                                </tr>
                            `).join("")}
                        </tbody>
                    </table>
                </div>
            </div>

            <div class="divi-card">
                <div class="divi-card-title">Validation Quality Score by Domain (%)</div>
                <div style="position:relative;height:230px;width:100%;"><canvas id="dqc-domain-chart"></canvas></div>
            </div>
        </div>
    `;
}

function renderMasterRegistryTab(counts) {
    const all = centralDataRepository.getAllMasterEtfs();
    const q = uiState.masterSearch.toLowerCase();
    const filtered = all.filter(e => {
        if (q && !`${e.ticker} ${e.isin} ${e.fundName} ${e.issuer} ${e.benchmarkIndex}`.toLowerCase().includes(q)) return false;
        if (uiState.masterStatus !== "all" && e.listingStatus !== uiState.masterStatus) return false;
        if (uiState.masterType !== "all" && e.instrumentType !== uiState.masterType) return false;
        if (uiState.masterClass !== "all" && e.assetClass !== uiState.masterClass) return false;
        return true;
    });

    return `
        <div class="divi-kpi-grid" style="margin-bottom:14px;">
            <div class="divi-kpi"><span>Active ETFs</span><strong style="color:#2ec282;">${counts.active}</strong></div>
            <div class="divi-kpi"><span>Newly Listed</span><strong style="color:var(--accent);">${counts.newlyListed}</strong></div>
            <div class="divi-kpi"><span>AMETFs (Actively Managed)</span><strong style="color:#e2bc69;">${counts.ametf}</strong></div>
            <div class="divi-kpi"><span>Suspended</span><strong style="color:#fbbf24;">${counts.suspended}</strong></div>
            <div class="divi-kpi"><span>Delisted (Archive)</span><strong style="color:#e55661;">${counts.delisted}</strong></div>
        </div>

        <div class="divi-card">
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px;">
                <input id="dqc-master-search" type="search" class="divi-input" style="flex:1;min-width:200px;" placeholder="Search ticker, ISIN, fund name, issuer or benchmark..." value="${esc(uiState.masterSearch)}" />
                <select id="dqc-master-status" class="divi-select" style="width:155px;">
                    ${["all", "Active", "Newly Listed", "Suspended", "Delisted"].map(s => `<option value="${s}" ${uiState.masterStatus === s ? "selected" : ""}>${s === "all" ? "All Statuses" : s}</option>`).join("")}
                </select>
                <select id="dqc-master-type" class="divi-select" style="width:145px;">
                    ${["all", "ETF", "AMETF", "Commodity ETF"].map(t => `<option value="${t}" ${uiState.masterType === t ? "selected" : ""}>${t === "all" ? "All Products" : t}</option>`).join("")}
                </select>
                <select id="dqc-master-class" class="divi-select" style="width:145px;">
                    ${["all", "SA Equity", "Global Equity", "Fixed Income", "Real Estate", "Commodities"].map(c => `<option value="${c}" ${uiState.masterClass === c ? "selected" : ""}>${c === "all" ? "All Asset Classes" : c}</option>`).join("")}
                </select>
                <span class="divi-chip">${filtered.length} / ${all.length} products</span>
            </div>

            <div style="overflow-x:auto;max-height:440px;overflow-y:auto;">
                <table class="divi-table">
                    <thead>
                        <tr>
                            <th>Ticker / ISIN</th>
                            <th>Master Name &amp; Issuer</th>
                            <th>Type</th>
                            <th>Status</th>
                            <th>Asset Class &amp; Sector</th>
                            <th>Benchmark</th>
                            <th>Currency Exposure</th>
                            <th class="num">TER / TIC</th>
                            <th>Factsheet</th>
                            <th>Admin</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${filtered.length === 0
                            ? `<tr><td colspan="10" style="text-align:center;color:var(--text-muted);padding:20px;">No master products match your filters.</td></tr>`
                            : filtered.slice(0, 160).map(e => {
                                const stKey = e.listingStatus === "Active" ? "active" : e.listingStatus === "Newly Listed" ? "new" : e.listingStatus === "Suspended" ? "warn" : "stale";
                                return `
                                    <tr>
                                        <td>
                                            <strong>${esc(e.ticker)}</strong>
                                            <div class="divi-sub" style="font-family:monospace;">${esc(e.isin)}</div>
                                        </td>
                                        <td>
                                            <strong style="font-size:11.5px;">${esc(e.fundName)}</strong>
                                            <div class="divi-sub">${esc(e.issuer)} &bull; Inc: ${esc(e.inceptionDate)}</div>
                                        </td>
                                        <td><span class="divi-chip">${esc(e.instrumentType)}</span></td>
                                        <td>${statusPillHtml(stKey, e.listingStatus)}</td>
                                        <td>
                                            <div>${esc(e.assetClass)}</div>
                                            <div class="divi-sub">${esc(e.sectorClassification)}</div>
                                        </td>
                                        <td class="divi-sub" style="max-width:160px;">${esc(e.benchmarkIndex)}</td>
                                        <td class="divi-sub">${esc(e.currencyExposure)}</td>
                                        <td class="num">
                                            <strong>${Number(e.ter || 0).toFixed(2)}%</strong>
                                            <div class="divi-sub">TIC ${Number(e.fundCosts?.tic || e.ter || 0).toFixed(2)}%</div>
                                        </td>
                                        <td><a href="${esc(e.factsheetUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:700;font-size:11px;text-decoration:none;">MDD ↗</a></td>
                                        <td><button type="button" class="divi-month-btn dqc-edit-btn" data-edit-ticker="${esc(e.ticker)}">Edit</button></td>
                                    </tr>
                                `;
                            }).join("")}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

function renderValidationTab(validation) {
    const excs = validation.exceptions || [];
    const rules = [
        "Missing Trading Days",
        "Duplicate Records",
        "Incorrect ETF Identifiers",
        "Invalid Prices",
        "Missing Holdings",
        "Inconsistent Constituent Weights",
        "Missing Distribution Information",
        "Abnormal Price Movements",
        "Currency Conversion Errors"
    ];

    const filtered = excs.filter(e => {
        if (uiState.excStatus !== "all" && e.status !== uiState.excStatus) return false;
        if (uiState.excSeverity !== "all" && e.severity !== uiState.excSeverity) return false;
        if (uiState.excCheck !== "all" && e.checkType !== uiState.excCheck) return false;
        return true;
    });

    return `
        <!-- 9 Automated Validation Rule Tiles -->
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;margin-bottom:14px;">
            ${rules.map(rule => {
                const open = excs.filter(e => e.checkType === rule && e.status === "open");
                const hasCrit = open.some(e => e.severity === "critical");
                const color = open.length === 0 ? "#2ec282" : hasCrit ? "#e55661" : "#fbbf24";
                const active = uiState.excCheck === rule;
                return `
                    <button type="button" class="dqc-rule-tile" data-rule="${esc(rule)}" style="text-align:left;padding:10px 12px;border-radius:8px;cursor:pointer;background:rgba(255,255,255,0.03);border:1px solid ${active ? 'var(--accent)' : 'var(--border-color)'};color:var(--text-primary);">
                        <div style="font-size:10px;color:var(--text-secondary);font-weight:600;">${esc(rule)}</div>
                        <div style="font-size:13px;font-weight:800;color:${color};margin-top:2px;">${open.length === 0 ? "PASS" : `${open.length} open`}</div>
                    </button>
                `;
            }).join("")}
        </div>

        <div class="divi-card">
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px;">
                <select id="dqc-exc-status" class="divi-select" style="width:155px;">
                    <option value="open" ${uiState.excStatus === "open" ? "selected" : ""}>Open Exceptions</option>
                    <option value="approved" ${uiState.excStatus === "approved" ? "selected" : ""}>Approved</option>
                    <option value="ignored" ${uiState.excStatus === "ignored" ? "selected" : ""}>Dismissed</option>
                    <option value="all" ${uiState.excStatus === "all" ? "selected" : ""}>All Statuses</option>
                </select>
                <select id="dqc-exc-severity" class="divi-select" style="width:140px;">
                    <option value="all" ${uiState.excSeverity === "all" ? "selected" : ""}>All Severities</option>
                    <option value="critical" ${uiState.excSeverity === "critical" ? "selected" : ""}>Critical</option>
                    <option value="warning" ${uiState.excSeverity === "warning" ? "selected" : ""}>Warning</option>
                    <option value="info" ${uiState.excSeverity === "info" ? "selected" : ""}>Info</option>
                </select>
                <select id="dqc-exc-rule" class="divi-select" style="width:220px;">
                    <option value="all" ${uiState.excCheck === "all" ? "selected" : ""}>All 9 Validation Rules</option>
                    ${rules.map(r => `<option value="${esc(r)}" ${uiState.excCheck === r ? "selected" : ""}>${esc(r)}</option>`).join("")}
                </select>
                <span class="divi-chip">${filtered.length} exception${filtered.length === 1 ? "" : "s"}</span>
            </div>

            ${filtered.length === 0
                ? `<div style="text-align:center;padding:28px;color:var(--text-muted);font-size:12px;">No data quality exceptions match the current filter.</div>`
                : `<div style="display:flex;flex-direction:column;gap:8px;max-height:440px;overflow-y:auto;">
                    ${filtered.slice(0, 80).map(ex => {
                        const borderCol = ex.severity === "critical" ? "#e55661" : ex.severity === "warning" ? "#f59e0b" : "#d4a84b";
                        return `
                            <div class="dqc-exc-card" data-exc-id="${esc(ex.id)}" style="padding:11px 13px;border-radius:8px;border:1px solid var(--border-color);border-left:4px solid ${borderCol};background:rgba(255,255,255,0.02);display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
                                <div style="flex:1;min-width:250px;">
                                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
                                        <strong>${esc(ex.ticker)}</strong>
                                        <span class="divi-chip">${esc(ex.checkType)}</span>
                                        ${statusPillHtml(ex.severity === "critical" ? "stale" : ex.severity === "warning" ? "warn" : "new", ex.severity.toUpperCase())}
                                        <span class="divi-sub">field: <code>${esc(ex.field)}</code></span>
                                    </div>
                                    <div style="font-size:11.5px;color:var(--text-primary);margin-bottom:4px;">${esc(ex.message)}</div>
                                    <div style="font-size:10.5px;color:var(--text-muted);">
                                        Detected: <strong style="color:#e55661;">${esc(ex.detectedValue)}</strong> &rarr; Suggested: <strong style="color:#2ec282;">${esc(ex.suggestedValue)}</strong>
                                    </div>
                                </div>
                                ${ex.status === "open" ? `
                                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                                        <input type="text" class="divi-input dqc-exc-override" style="width:160px;font-size:11px;padding:4px 8px;" placeholder="Override value" value="${ex.autoFixable ? esc(ex.suggestedValue) : ""}" />
                                        <button type="button" class="divi-tax-preset-btn active dqc-approve-exc" data-exc-approve="${esc(ex.id)}">Approve Correction</button>
                                        <button type="button" class="divi-month-btn dqc-dismiss-exc" data-exc-dismiss="${esc(ex.id)}">Dismiss</button>
                                    </div>
                                ` : `<div class="divi-sub">Reviewed by ${esc(ex.decidedBy || "Admin")} &bull; ${esc(fmtTs(ex.decidedAt))}</div>`}
                            </div>
                        `;
                    }).join("")}
                </div>`}
        </div>
    `;
}

function renderSourcesTab() {
    const sources = centralDataRepository.getDataSources();
    return `
        <div style="padding:12px 14px;border-radius:8px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.3);margin-bottom:14px;font-size:11.5px;display:flex;gap:10px;align-items:flex-start;">
            <i data-lucide="scale" style="width:17px;height:17px;color:#fbbf24;flex-shrink:0;margin-top:1px;"></i>
            <div>
                <strong style="color:var(--text-primary);">Licensing &amp; Redistribution Compliance:</strong>
                All JSE EOD pricing, issuer MDD factsheets, SENS announcements, and macro FX feeds are ingested strictly under public disclosure and analytical-use terms. Raw exchange tick feeds are not represented and may not be commercially redistributed without formal exchange or vendor licensing.
            </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:12px;">
            ${sources.map(s => `
                <div class="divi-card" style="display:flex;flex-direction:column;gap:8px;">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                        <div>
                            <div style="font-size:10px;font-weight:700;color:var(--accent);text-transform:uppercase;">${esc(s.category)}</div>
                            <strong style="font-size:13.5px;">${esc(s.name)}</strong>
                        </div>
                        ${statusPillHtml("fresh", s.status)}
                    </div>
                    <div style="display:flex;flex-wrap:wrap;gap:5px;">
                        ${s.domains.map(d => `<span class="divi-chip">${esc(d)}</span>`).join("")}
                    </div>
                    <div class="divi-sub"><strong>Integration:</strong> ${esc(s.integrationMode)}</div>
                    <div class="divi-sub"><strong>Licence:</strong> ${esc(s.licenseType)}</div>
                    <div class="divi-sub"><strong>Attribution:</strong> ${esc(s.attribution)} &bull; <strong>Last Sync:</strong> ${esc(s.lastSync || "Reference")}</div>
                    <div style="margin-top:auto;padding:8px 10px;border-radius:6px;background:rgba(245,158,11,0.06);border:1px solid rgba(245,158,11,0.22);font-size:10.5px;color:var(--text-secondary);">
                        ${esc(s.redistributionNotice)}
                    </div>
                </div>
            `).join("")}
        </div>
    `;
}

function renderSchemaTab() {
    const all = centralDataRepository.getAllMasterEtfs();
    const chosen = centralDataRepository.getMasterEtf(uiState.schemaTicker) || all[0];
    const snapshot = chosen ? {
        ticker: chosen.ticker,
        isin: chosen.isin,
        fundName: chosen.fundName,
        issuer: chosen.issuer,
        instrumentType: chosen.instrumentType,
        listingStatus: chosen.listingStatus,
        inceptionDate: chosen.inceptionDate,
        assetClass: chosen.assetClass,
        sectorClassification: chosen.sectorClassification,
        currency: chosen.currency,
        currencyExposure: chosen.currencyExposure,
        benchmarkIndex: chosen.benchmarkIndex,
        fundCosts: chosen.fundCosts,
        factsheetUrl: chosen.factsheetUrl,
        dailyPrices: {
            pointCount: (chosen.history || []).length,
            eodPrice: chosen.eodPrice,
            coverageStart: chosen.priceCoverageStart,
            coverageEnd: chosen.priceCoverageEnd
        },
        returns: {
            monthlyCount: (chosen.monthlyReturns || []).length,
            annualReturns: chosen.annualReturns || [],
            performance: chosen.performance || null
        },
        holdings: {
            constituentCount: (chosen.holdings || []).length,
            weightSumPct: chosen.holdingsWeightSum,
            holdingsDate: chosen.holdingsDate
        },
        distributionHistory: {
            dividendYield: chosen.dividendYield,
            distributionFrequency: chosen.distributionFrequency
        },
        provenance: chosen.provenance
    } : {};

    return `
        <div class="divi-grid-2">
            <div class="divi-card">
                <div class="divi-card-title">13-Entity Canonical Data Model Coverage (%)</div>
                <div style="position:relative;height:360px;width:100%;"><canvas id="dqc-schema-chart"></canvas></div>
            </div>
            <div class="divi-card">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
                    <div class="divi-card-title" style="margin:0;">Canonical Master Record Inspector</div>
                    <select id="dqc-schema-ticker" class="divi-select" style="width:220px;font-size:11px;">
                        ${all.map(e => `<option value="${esc(e.ticker)}" ${chosen && e.ticker === chosen.ticker ? "selected" : ""}>${esc(e.ticker)} — ${esc(e.fundName)} (${esc(e.listingStatus)})</option>`).join("")}
                    </select>
                </div>
                <pre style="background:rgba(0,0,0,0.28);border:1px solid var(--border-color);border-radius:8px;padding:12px;font-size:10.5px;color:var(--text-secondary);max-height:330px;overflow:auto;margin:0;line-height:1.45;">${esc(JSON.stringify(snapshot, null, 2))}</pre>
            </div>
        </div>
    `;
}

function renderAuditTab() {
    const logs = centralDataRepository.getAuditTrail();
    const q = uiState.auditSearch.toLowerCase();
    const filtered = logs.filter(l => {
        if (uiState.auditAction !== "all" && l.action !== uiState.auditAction) return false;
        if (q && !`${l.ticker} ${l.field} ${l.action} ${l.actor} ${l.oldValue} ${l.newValue} ${l.source}`.toLowerCase().includes(q)) return false;
        return true;
    });

    return `
        <div class="divi-card">
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px;">
                <input id="dqc-audit-search" type="search" class="divi-input" style="flex:1;min-width:190px;" placeholder="Filter audit log by ticker, field, actor or change..." value="${esc(uiState.auditSearch)}" />
                <select id="dqc-audit-action" class="divi-select" style="width:185px;">
                    ${["all", "DATASET_INGEST", "VALIDATION_RUN", "EXCEPTION_APPROVED", "EXCEPTION_DISMISSED", "MASTER_RECORD_UPDATE", "DISTRIBUTION_RECORDED"].map(a => `<option value="${a}" ${uiState.auditAction === a ? "selected" : ""}>${a === "all" ? "All Actions" : a}</option>`).join("")}
                </select>
                <span class="divi-chip">${filtered.length} entries</span>
                <button type="button" id="dqc-export-audit-json" class="divi-month-btn">Export JSON</button>
                <button type="button" id="dqc-export-audit-csv" class="divi-month-btn">Export CSV</button>
            </div>

            <div style="overflow-x:auto;max-height:420px;overflow-y:auto;">
                <table class="divi-table">
                    <thead><tr><th>Timestamp</th><th>Action</th><th>Ticker</th><th>Field</th><th>Change (Old &rarr; New)</th><th>Actor</th><th>Source</th></tr></thead>
                    <tbody>
                        ${filtered.length === 0
                            ? `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:20px;">No audit trail entries yet. Run validation or approve a correction to log an event.</td></tr>`
                            : filtered.slice(0, 150).map(l => `
                                <tr>
                                    <td class="divi-sub" style="white-space:nowrap;">${esc(fmtTs(l.timestamp))}</td>
                                    <td><span class="divi-chip">${esc(l.action)}</span></td>
                                    <td><strong>${esc(l.ticker)}</strong></td>
                                    <td><code>${esc(l.field)}</code></td>
                                    <td style="font-size:11px;">
                                        <span style="color:#e55661;">${esc(String(l.oldValue || "—").slice(0, 80))}</span>
                                        &rarr; <strong style="color:#2ec282;">${esc(String(l.newValue || "—").slice(0, 80))}</strong>
                                    </td>
                                    <td class="divi-sub">${esc(l.actor)}</td>
                                    <td class="divi-sub">${esc(l.source)}</td>
                                </tr>
                            `).join("")}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

function renderAdminEditModal() {
    if (!uiState.editingTicker) return "";
    const e = centralDataRepository.getMasterEtf(uiState.editingTicker);
    if (!e) return "";
    return `
        <div id="dqc-admin-edit-overlay" style="position:fixed;inset:0;background:rgba(0,0,0,0.72);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;z-index:10050;padding:16px;">
            <div class="glass-box" style="width:100%;max-width:540px;padding:22px;border-radius:12px;border:1px solid var(--border-color);background:var(--bg-surface,#0f172a);">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--border-color);">
                    <h4 style="margin:0;font-size:15px;font-weight:800;color:var(--accent);">Admin Master Record Edit — ${esc(e.ticker)}</h4>
                    <button type="button" id="dqc-edit-close" style="background:none;border:none;color:var(--text-muted);font-size:20px;cursor:pointer;">&times;</button>
                </div>
                <form id="dqc-edit-form" style="display:flex;flex-direction:column;gap:10px;">
                    <div><label class="divi-label">Fund Name</label><input id="dqc-ed-name" class="divi-input" style="width:100%;" value="${esc(e.fundName)}" required /></div>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                        <div><label class="divi-label">JSE ISIN</label><input id="dqc-ed-isin" class="divi-input" style="width:100%;" value="${esc(e.isin)}" required /></div>
                        <div>
                            <label class="divi-label">Listing Status</label>
                            <select id="dqc-ed-status" class="divi-select" style="width:100%;">
                                ${["Active", "Newly Listed", "Suspended", "Delisted"].map(s => `<option value="${s}" ${e.listingStatus === s ? "selected" : ""}>${s}</option>`).join("")}
                            </select>
                        </div>
                    </div>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                        <div>
                            <label class="divi-label">Product Type</label>
                            <select id="dqc-ed-type" class="divi-select" style="width:100%;">
                                ${["ETF", "AMETF", "Commodity ETF"].map(t => `<option value="${t}" ${e.instrumentType === t ? "selected" : ""}>${t}</option>`).join("")}
                            </select>
                        </div>
                        <div><label class="divi-label">Sector</label><input id="dqc-ed-sector" class="divi-input" style="width:100%;" value="${esc(e.sectorClassification)}" /></div>
                    </div>
                    <div><label class="divi-label">Benchmark Index</label><input id="dqc-ed-bench" class="divi-input" style="width:100%;" value="${esc(e.benchmarkIndex)}" /></div>
                    <div><label class="divi-label">Currency Exposure</label><input id="dqc-ed-curr" class="divi-input" style="width:100%;" value="${esc(e.currencyExposure)}" /></div>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                        <div><label class="divi-label">TER (%)</label><input id="dqc-ed-ter" type="number" step="0.01" min="0" class="divi-input" style="width:100%;" value="${Number(e.ter || 0)}" /></div>
                        <div><label class="divi-label">Dividend Yield (%)</label><input id="dqc-ed-yield" type="number" step="0.01" min="0" class="divi-input" style="width:100%;" value="${Number(e.dividendYield || 0)}" /></div>
                    </div>
                    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
                        <button type="button" id="dqc-edit-cancel" class="divi-month-btn">Cancel</button>
                        <button type="submit" class="divi-tax-preset-btn active">Save &amp; Log to Audit Trail</button>
                    </div>
                </form>
            </div>
        </div>
    `;
}

function renderWorkspaceCharts(validation) {
    if (typeof Chart === "undefined") return;
    destroyDqCharts();

    if (uiState.activeTab === "overview") {
        const canvas = document.getElementById("dqc-domain-chart");
        if (canvas) {
            const cs = validation.categoryScores || {};
            domainChartInst = new Chart(canvas.getContext("2d"), {
                type: "bar",
                data: {
                    labels: ["Identifiers", "Daily Pricing", "Holdings & Wts", "Distributions", "FX Conversion"],
                    datasets: [{
                        label: "Quality Score (%)",
                        data: [cs.identifiers ?? 100, cs.pricing ?? 100, cs.holdings ?? 100, cs.distributions ?? 100, cs.currencyFx ?? 100],
                        backgroundColor: ["rgba(212, 168, 75,0.7)", "rgba(46, 194, 130,0.7)", "rgba(212, 168, 75,0.7)", "rgba(245,158,11,0.7)", "rgba(59,130,246,0.7)"],
                        borderRadius: 5
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { ticks: { color: "#94a3b8", font: { size: 10 } }, grid: { display: false } },
                        y: { min: 0, max: 100, ticks: { color: "#94a3b8", callback: v => `${v}%` }, grid: { color: "rgba(255,255,255,0.06)" } }
                    }
                }
            });
        }
    } else if (uiState.activeTab === "schema") {
        const canvas = document.getElementById("dqc-schema-chart");
        if (canvas) {
            const cov = centralDataRepository.getSchemaCoverage();
            schemaChartInst = new Chart(canvas.getContext("2d"), {
                type: "bar",
                data: {
                    labels: cov.map(r => r.entity),
                    datasets: [{
                        label: "Coverage (%)",
                        data: cov.map(r => r.percent),
                        backgroundColor: cov.map(r => r.percent >= 90 ? "rgba(46, 194, 130,0.75)" : r.percent >= 60 ? "rgba(212, 168, 75,0.72)" : "rgba(245,158,11,0.72)"),
                        borderRadius: 4
                    }]
                },
                options: {
                    indexAxis: "y",
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { min: 0, max: 100, ticks: { color: "#94a3b8", callback: v => `${v}%` }, grid: { color: "rgba(255,255,255,0.06)" } },
                        y: { ticks: { color: "#cbd5e1", font: { size: 10 } }, grid: { display: false } }
                    }
                }
            });
        }
    }
}

export function renderDataQualityWorkspace(containerId = "data-quality-workspace-container") {
    const container = document.getElementById(containerId);
    if (!container) return;
    uiState.containerId = containerId;

    const counts = centralDataRepository.getMasterRegistryCounts();
    const validation = centralDataRepository.getValidationSummary();
    const freshness = centralDataRepository.getFreshnessReport();
    const recon = centralDataRepository.getReconciliationReport();
    const audit = computeDataQualityAudit();
    const openWarnCrit = validation.exceptions.filter(e => e.status === "open" && (e.severity === "critical" || e.severity === "warning")).length;

    const tabs = [
        { id: "overview",   label: "Overview & Freshness", icon: "gauge" },
        { id: "master",     label: `Master ETF Registry (${counts.total})`, icon: "database" },
        { id: "validation", label: `Validation & Exceptions (${openWarnCrit})`, icon: "alert-octagon" },
        { id: "sources",    label: "Data Sources & Provenance", icon: "globe" },
        { id: "schema",     label: "Canonical Schema (13)", icon: "code-2" },
        { id: "audit",      label: `Audit Trail (${centralDataRepository.getAuditTrail().length})`, icon: "history" }
    ];

    let body = "";
    if (uiState.activeTab === "master") body = renderMasterRegistryTab(counts);
    else if (uiState.activeTab === "validation") body = renderValidationTab(validation);
    else if (uiState.activeTab === "sources") body = renderSourcesTab();
    else if (uiState.activeTab === "schema") body = renderSchemaTab();
    else if (uiState.activeTab === "audit") body = renderAuditTab();
    else body = renderOverviewTab(counts, validation, freshness, recon, audit);

    container.innerHTML = `
        <div class="glass-box divi-shell" id="central-data-quality-workspace">
            <div class="divi-header">
                <div style="display:flex;align-items:center;gap:12px;">
                    <div class="divi-icon"><i data-lucide="shield-check" style="width:20px;height:20px;"></i></div>
                    <div>
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                            <h3 style="margin:0;font-size:17px;font-weight:800;">Central Data Intelligence &amp; Quality Centre</h3>
                            <span class="divi-badge">SINGLE SOURCE OF TRUTH</span>
                        </div>
                        <span style="font-size:11.5px;color:var(--text-muted);">
                            ${counts.total} Master Products (${counts.tradable} Tradable &bull; ${counts.ametf} AMETFs &bull; ${counts.suspended} Suspended &bull; ${counts.delisted} Delisted) &bull; Health Score ${validation.healthScore}%
                        </span>
                    </div>
                </div>
                <div class="divi-top-controls">
                    <span class="divi-chip holdings-last-updated-pill" data-holdings-updated-scope="all" title="Date when portfolio &amp; ETF holdings were last refreshed">
                        Holdings Updated: <strong class="holdings-updated-date-val">${esc(getHoldingsLastUpdatedMeta().latestCombinedFormatted)}</strong>
                    </span>
                    <button type="button" id="dqc-btn-refresh-holdings" class="divi-month-btn" style="border-color:rgba(212,168,75,0.45);color:var(--accent);font-weight:700;">
                        <i data-lucide="refresh-cw" style="width:12px;height:12px;"></i> Refresh Holdings
                    </button>
                    <button type="button" id="dqc-btn-rerun" class="divi-tax-preset-btn active">
                        <i data-lucide="refresh-cw" style="width:12px;height:12px;"></i> Re-Run 9-Rule Validation
                    </button>
                    <button type="button" id="dqc-btn-csv" class="divi-month-btn">
                        <i data-lucide="download" style="width:12px;height:12px;"></i> Audit CSV
                    </button>
                </div>
            </div>

            <div class="divi-tabs" role="tablist">
                ${tabs.map(t => `
                    <button type="button" class="divi-tab-btn ${uiState.activeTab === t.id ? "active" : ""}" data-dqc-tab="${t.id}" role="tab">
                        <i data-lucide="${t.icon}" style="width:13px;height:13px;"></i> ${esc(t.label)}
                    </button>
                `).join("")}
            </div>

            <div class="divi-body">${body}</div>
            ${renderAdminEditModal()}
        </div>
    `;

    bindDqEvents(container);
    renderWorkspaceCharts(validation);
    if (typeof window !== "undefined" && window.lucide && window.lucide.createIcons) {
        window.lucide.createIcons();
    }
}

function downloadBlob(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function bindDqEvents(container) {
    const rerender = () => renderDataQualityWorkspace(uiState.containerId);

    container.querySelectorAll("[data-dqc-tab]").forEach(btn => {
        btn.addEventListener("click", () => { uiState.activeTab = btn.getAttribute("data-dqc-tab"); rerender(); });
    });

    const refreshHoldingsBtn = container.querySelector("#dqc-btn-refresh-holdings");
    if (refreshHoldingsBtn) refreshHoldingsBtn.addEventListener("click", async () => {
        refreshHoldingsBtn.disabled = true;
        refreshHoldingsBtn.innerHTML = `<i data-lucide="refresh-cw" class="loading-icon-pulse" style="width:12px;height:12px;"></i> Refreshing…`;
        try {
            const res = await refreshAllPortfolioHoldings({ trigger: "manual", silent: false });
            centralDataRepository.appendAudit({
                action: "HOLDINGS_REFRESH",
                ticker: "ALL",
                field: "portfolio_and_etf_holdings",
                oldValue: "-",
                newValue: `Refreshed ${res?.etfHoldings?.meta?.lastUpdatedDate || new Date().toISOString().slice(0, 10)}`,
                source: "Data Quality Centre Manual Refresh"
            });
        } finally {
            rerender();
        }
    });

    const rerunBtn = container.querySelector("#dqc-btn-rerun");
    if (rerunBtn) rerunBtn.addEventListener("click", () => {
        centralDataRepository.runValidationSuite();
        centralDataRepository.appendAudit({
            action: "VALIDATION_RUN",
            ticker: "ALL",
            field: "9_validation_rules",
            oldValue: "-",
            newValue: `Health Score ${centralDataRepository.getValidationSummary().healthScore}%`,
            source: "Admin Manual Run"
        });
        rerender();
    });

    const csvBtn = container.querySelector("#dqc-btn-csv");
    if (csvBtn) csvBtn.addEventListener("click", () => downloadDataQualityAuditCsv());

    // Master Registry filters
    const bindVal = (sel, ev, key) => {
        const el = container.querySelector(sel);
        if (el) el.addEventListener(ev, e => { uiState[key] = e.target.value; rerender(); });
    };
    bindVal("#dqc-master-search", "change", "masterSearch");
    bindVal("#dqc-master-status", "change", "masterStatus");
    bindVal("#dqc-master-type", "change", "masterType");
    bindVal("#dqc-master-class", "change", "masterClass");

    container.querySelectorAll(".dqc-edit-btn").forEach(btn => {
        btn.addEventListener("click", () => { uiState.editingTicker = btn.getAttribute("data-edit-ticker"); rerender(); });
    });

    // Admin Edit Modal
    const closeEdit = () => { uiState.editingTicker = null; rerender(); };
    const closeX = container.querySelector("#dqc-edit-close");
    const cancelBtn = container.querySelector("#dqc-edit-cancel");
    if (closeX) closeX.addEventListener("click", closeEdit);
    if (cancelBtn) cancelBtn.addEventListener("click", closeEdit);

    const editForm = container.querySelector("#dqc-edit-form");
    if (editForm) {
        editForm.addEventListener("submit", e => {
            e.preventDefault();
            if (!uiState.editingTicker) return;
            centralDataRepository.applyAdminRecordOverride(uiState.editingTicker, {
                fundName: container.querySelector("#dqc-ed-name").value.trim(),
                isin: container.querySelector("#dqc-ed-isin").value.trim().toUpperCase(),
                listingStatus: container.querySelector("#dqc-ed-status").value,
                instrumentType: container.querySelector("#dqc-ed-type").value,
                sectorClassification: container.querySelector("#dqc-ed-sector").value.trim(),
                benchmarkIndex: container.querySelector("#dqc-ed-bench").value.trim(),
                currencyExposure: container.querySelector("#dqc-ed-curr").value.trim(),
                ter: parseFloat(container.querySelector("#dqc-ed-ter").value) || 0,
                dividendYield: parseFloat(container.querySelector("#dqc-ed-yield").value) || 0
            }, "Admin Master Registry Edit");
            uiState.editingTicker = null;
            rerender();
        });
    }

    // Validation & Exceptions
    container.querySelectorAll(".dqc-rule-tile").forEach(tile => {
        tile.addEventListener("click", () => {
            const r = tile.getAttribute("data-rule");
            uiState.excCheck = uiState.excCheck === r ? "all" : r;
            rerender();
        });
    });
    bindVal("#dqc-exc-status", "change", "excStatus");
    bindVal("#dqc-exc-severity", "change", "excSeverity");
    bindVal("#dqc-exc-rule", "change", "excCheck");

    container.querySelectorAll(".dqc-approve-exc").forEach(btn => {
        btn.addEventListener("click", () => {
            const card = btn.closest(".dqc-exc-card");
            const inp = card ? card.querySelector(".dqc-exc-override") : null;
            centralDataRepository.approveExceptionCorrection(btn.getAttribute("data-exc-approve"), inp ? inp.value : null);
            rerender();
        });
    });
    container.querySelectorAll(".dqc-dismiss-exc").forEach(btn => {
        btn.addEventListener("click", () => {
            centralDataRepository.dismissException(btn.getAttribute("data-exc-dismiss"));
            rerender();
        });
    });

    // Schema Ticker Picker
    bindVal("#dqc-schema-ticker", "change", "schemaTicker");

    // Audit filters & exports
    bindVal("#dqc-audit-search", "change", "auditSearch");
    bindVal("#dqc-audit-action", "change", "auditAction");

    const expJson = container.querySelector("#dqc-export-audit-json");
    if (expJson) expJson.addEventListener("click", () => {
        downloadBlob(`jse-etf-audit-trail-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(centralDataRepository.getAuditTrail(), null, 2), "application/json");
    });

    const expCsv = container.querySelector("#dqc-export-audit-csv");
    if (expCsv) expCsv.addEventListener("click", () => {
        const rows = centralDataRepository.getAuditTrail();
        const header = "timestamp,action,ticker,field,oldValue,newValue,actor,source,status";
        const csv = [header, ...rows.map(r => [r.timestamp, r.action, r.ticker, r.field, r.oldValue, r.newValue, r.actor, r.source, r.status].map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","))].join("\n");
        downloadBlob(`jse-etf-audit-trail-${new Date().toISOString().slice(0, 10)}.csv`, csv, "text/csv");
    });
}

if (typeof window !== "undefined") {
    window.renderDataQualityWorkspace = renderDataQualityWorkspace;
}
