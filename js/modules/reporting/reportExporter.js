/**
 * js/modules/reporting/reportExporter.js
 * Prompt 10 — Institutional PDF Generator (with Vector SVG Charts),
 * Multi-Worksheet Excel Workbook Exporter & Saved Reports Archive.
 */

const KEY_SAVED_REPORTS = "jse_saved_reports_v1";

function escHtml(s) {
    return String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function xmlEsc(s) {
    return String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function getScopedUserId() {
    if (typeof window !== "undefined" && window.currentUser && window.currentUser.id) {
        return String(window.currentUser.id);
    }
    return "guest_local";
}

// ─── VECTOR SVG CHART RENDERER (FOR CRISP A4 PDF REPORTS) ─────────────────────
export function renderSvgChart(chartSpec) {
    if (!chartSpec || !Array.isArray(chartSpec.labels) || chartSpec.labels.length === 0 || !Array.isArray(chartSpec.datasets) || chartSpec.datasets.length === 0) {
        return "";
    }

    const width = 680;
    const height = 220;
    const padL = 56, padR = 20, padT = 26, padB = 40;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const allVals = chartSpec.datasets.flatMap(ds => (ds.data || []).map(Number).filter(Number.isFinite));
    if (allVals.length === 0) return "";
    let minVal = Math.min(...allVals);
    let maxVal = Math.max(...allVals);
    if (chartSpec.type === "bar") minVal = Math.min(0, minVal);
    if (Math.abs(maxVal - minVal) < 1e-6) { maxVal += 1; minVal -= 1; }
    const range = maxVal - minVal;

    const yFor = (v) => padT + plotH - ((v - minVal) / range) * plotH;
    const gridLines = [0, 0.25, 0.5, 0.75, 1].map(f => {
        const val = minVal + f * range;
        const y = yFor(val);
        return `
            <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-width="1"/>
            <text x="${padL - 8}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="9" fill="#64748b">${Math.abs(val) >= 1000 ? Math.round(val).toLocaleString("en-ZA") : val.toFixed(1)}</text>
        `;
    }).join("");

    let bodySvg = "";
    const labels = chartSpec.labels;

    if (chartSpec.type === "bar") {
        const nGroups = labels.length;
        const nSeries = chartSpec.datasets.length;
        const groupW = plotW / Math.max(1, nGroups);
        const barW = Math.max(8, Math.min(34, (groupW * 0.72) / Math.max(1, nSeries)));
        const zeroY = yFor(Math.max(minVal, Math.min(maxVal, 0)));

        bodySvg = labels.map((lbl, gi) => {
            const groupX = padL + gi * groupW + (groupW - barW * nSeries) / 2;
            const bars = chartSpec.datasets.map((ds, si) => {
                const v = Number(ds.data[gi] || 0);
                const yVal = yFor(v);
                const top = Math.min(yVal, zeroY);
                const h = Math.max(2, Math.abs(zeroY - yVal));
                const x = groupX + si * barW;
                const fill = ds.color || (si === 0 ? "#0f4c81" : "#0ea5e9");
                return `<rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${(barW - 2).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${fill}"/>`;
            }).join("");
            const cx = padL + gi * groupW + groupW / 2;
            return `${bars}<text x="${cx.toFixed(1)}" y="${height - 14}" text-anchor="middle" font-size="9" fill="#334155">${escHtml(String(lbl).slice(0, 14))}</text>`;
        }).join("");
    } else {
        // Line chart
        const nPts = labels.length;
        const xFor = (i) => padL + (nPts > 1 ? (i / (nPts - 1)) * plotW : plotW / 2);
        const lines = chartSpec.datasets.map((ds, si) => {
            const color = ds.color || (si === 0 ? "#0f4c81" : "#d97706");
            const pts = (ds.data || []).map((v, i) => `${xFor(i).toFixed(1)},${yFor(Number(v || 0)).toFixed(1)}`).join(" ");
            return `<polyline fill="none" stroke="${color}" stroke-width="2.4" ${si > 0 ? 'stroke-dasharray="5,3"' : ''} points="${pts}"/>`;
        }).join("");
        const step = Math.max(1, Math.ceil(nPts / 8));
        const xTicks = labels.map((lbl, i) => (i % step === 0 || i === nPts - 1)
            ? `<text x="${xFor(i).toFixed(1)}" y="${height - 14}" text-anchor="middle" font-size="9" fill="#334155">${escHtml(String(lbl).slice(0, 10))}</text>`
            : ""
        ).join("");
        bodySvg = lines + xTicks;
    }

    const legend = chartSpec.datasets.map((ds, i) => `
        <rect x="${padL + i * 165}" y="6" width="10" height="10" rx="2" fill="${ds.color || "#0f4c81"}"/>
        <text x="${padL + i * 165 + 15}" y="14" font-size="9.5" font-weight="600" fill="#1e293b">${escHtml(ds.label || "Series")}</text>
    `).join("");

    return `
        <div class="pdf-chart-box">
            <div class="pdf-chart-title">${escHtml(chartSpec.title || "")}</div>
            <svg viewBox="0 0 ${width} ${height}" width="100%" height="auto" xmlns="http://www.w3.org/2000/svg" style="display:block; background:#ffffff; border:1px solid #e2e8f0; border-radius:6px;">
                ${legend}
                ${gridLines}
                ${bodySvg}
            </svg>
        </div>
    `;
}

// ─── INSTITUTIONAL PRINTABLE PDF HTML GENERATOR ───────────────────────────────
export function buildPrintablePdfHtml(report) {
    const m = report.metadata || {};
    const exec = report.executiveSummary || {};
    const sections = report.sections || [];

    const kpiHtml = (exec.kpis || []).map(k => `
        <div class="pdf-kpi">
            <div class="pdf-kpi-lbl">${escHtml(k.label)}</div>
            <div class="pdf-kpi-val">${escHtml(k.value)}</div>
            <div class="pdf-kpi-sub">${escHtml(k.sub || "")}</div>
        </div>
    `).join("");

    const sectionsHtml = sections.map(sec => {
        let body = "";
        if (sec.type === "kv" && Array.isArray(sec.items)) {
            body = `<div class="pdf-kv-grid">${sec.items.map(it => `
                <div class="pdf-kv-row">
                    <span class="pdf-kv-k">${escHtml(it.label)}</span>
                    <span class="pdf-kv-v">${escHtml(it.value)}</span>
                </div>
            `).join("")}</div>`;
        } else if (sec.type === "table") {
            body = `
                <table class="pdf-table">
                    <thead><tr>${(sec.headers || []).map(h => `<th>${escHtml(h)}</th>`).join("")}</tr></thead>
                    <tbody>
                        ${(sec.rows || []).map(r => `<tr>${r.map(c => `<td>${escHtml(c)}</td>`).join("")}</tr>`).join("")}
                    </tbody>
                </table>
            `;
        }
        const chartHtml = sec.chart ? renderSvgChart(sec.chart) : "";
        return `
            <section class="pdf-section">
                <h2>${escHtml(sec.title)}</h2>
                ${body}
                ${chartHtml}
            </section>
        `;
    }).join("");

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>${escHtml(m.title || "JSE ETF Analyzer Institutional Report")}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', 'IBM Plex Sans', Arial, sans-serif; color: #0f172a; background: #ffffff; margin: 0; padding: 24px; font-size: 11px; line-height: 1.45; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .pdf-masthead { background: linear-gradient(135deg, #0b132b 0%, #1c2541 100%); color: #ffffff; padding: 20px 24px; border-radius: 8px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
  .pdf-brand { font-size: 11px; font-weight: 800; letter-spacing: 1.4px; text-transform: uppercase; color: #38bdf8; margin-bottom: 4px; }
  .pdf-title { font-size: 20px; font-weight: 800; margin: 0 0 4px; color: #ffffff; }
  .pdf-sub { font-size: 11px; color: #cbd5e1; margin: 0; }
  .pdf-meta-right { text-align: right; font-size: 10px; color: #cbd5e1; white-space: nowrap; }
  .pdf-meta-right strong { color: #ffffff; display: block; }
  .pdf-exec-box { background: #f8fafc; border: 1px solid #cbd5e1; border-left: 4px solid #0284c7; border-radius: 6px; padding: 14px 16px; margin-bottom: 16px; break-inside: avoid; }
  .pdf-exec-box h3 { margin: 0 0 6px; font-size: 12.5px; color: #0f172a; text-transform: uppercase; letter-spacing: 0.4px; }
  .pdf-exec-box p { margin: 0 0 12px; font-size: 11px; color: #334155; }
  .pdf-kpi-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .pdf-kpi { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 10px; }
  .pdf-kpi-lbl { font-size: 9px; font-weight: 700; text-transform: uppercase; color: #64748b; }
  .pdf-kpi-val { font-size: 14px; font-weight: 800; color: #0f172a; margin: 2px 0; }
  .pdf-kpi-sub { font-size: 9px; color: #475569; }
  .pdf-section { margin-bottom: 18px; break-inside: avoid; }
  .pdf-section h2 { font-size: 13px; font-weight: 800; color: #0f172a; border-bottom: 2px solid #0f172a; padding-bottom: 4px; margin: 0 0 10px; text-transform: uppercase; letter-spacing: 0.3px; }
  .pdf-table { width: 100%; border-collapse: collapse; font-size: 10px; margin-bottom: 10px; }
  .pdf-table th { background: #1e293b; color: #ffffff; text-align: left; padding: 6px 8px; font-weight: 700; font-size: 9.5px; }
  .pdf-table td { padding: 5.5px 8px; border-bottom: 1px solid #e2e8f0; color: #1e293b; }
  .pdf-table tbody tr:nth-child(even) { background: #f8fafc; }
  .pdf-kv-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px 14px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px 12px; }
  .pdf-kv-row { display: flex; flex-direction: column; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
  .pdf-kv-k { font-size: 9px; font-weight: 700; text-transform: uppercase; color: #64748b; }
  .pdf-kv-v { font-size: 10.5px; font-weight: 600; color: #0f172a; }
  .pdf-chart-box { margin-top: 10px; break-inside: avoid; }
  .pdf-chart-title { font-size: 10px; font-weight: 700; color: #334155; margin-bottom: 4px; }
  .pdf-gov-box { background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 6px; padding: 12px 14px; margin-top: 16px; font-size: 9.5px; color: #334155; break-inside: avoid; }
  .pdf-gov-box strong { color: #0f172a; }
  .pdf-disclaimer { margin-top: 12px; padding-top: 10px; border-top: 1px solid #cbd5e1; font-size: 8.5px; color: #64748b; line-height: 1.45; }
  .pdf-toolbar { margin-bottom: 14px; display: flex; justify-content: flex-end; gap: 8px; }
  .pdf-toolbar button { padding: 8px 16px; background: #0f172a; color: #fff; border: none; border-radius: 6px; font-weight: 700; cursor: pointer; font-size: 12px; }
  @media print { .pdf-toolbar { display: none !important; } body { padding: 0; } }
</style>
</head>
<body>
  <div class="pdf-toolbar">
    <button onclick="window.print()">Print / Save as PDF</button>
  </div>

  <header class="pdf-masthead">
    <div>
      <div class="pdf-brand">${escHtml(m.branding?.platformName || "JSE ETF Analyzer")} · ${escHtml(m.branding?.division || "Institutional Research")}</div>
      <h1 class="pdf-title">${escHtml(m.title || "Investment Report")}</h1>
      <p class="pdf-sub">${escHtml(m.subtitle || "")}</p>
    </div>
    <div class="pdf-meta-right">
      <strong>Report ID: ${escHtml(m.reportId || "")}</strong>
      <div>Generated: ${escHtml(m.generatedDateLabel || "")}</div>
      <div>Period: ${escHtml(m.reportingPeriod || "")}</div>
      <div>Jurisdiction: JSE · ZAR</div>
    </div>
  </header>

  <div class="pdf-exec-box">
    <h3>Executive Summary — ${escHtml(exec.headline || "")}</h3>
    <p>${escHtml(exec.narrative || "")}</p>
    <div class="pdf-kpi-grid">${kpiHtml}</div>
  </div>

  ${sectionsHtml}

  <div class="pdf-gov-box">
    <div><strong>Methodology:</strong> ${escHtml(m.methodology || "")}</div>
    <div style="margin-top:6px;"><strong>Data Sources &amp; Provenance:</strong> ${escHtml((m.dataSources || []).join(" · "))}</div>
    <div class="pdf-disclaimer">${escHtml(m.disclaimer || "")}</div>
  </div>
</body>
</html>`;
}

/**
 * Opens the institutional PDF report in a clean print-ready window (triggers browser Save as PDF).
 */
export function exportReportToPdf(report) {
    const html = buildPrintablePdfHtml(report);
    if (typeof window === "undefined") return html;
    const win = window.open("", "_blank", "width=960,height=1080");
    if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
        setTimeout(() => {
            try { win.focus(); win.print(); } catch (_) {}
        }, 350);
    } else {
        // Popup blocker fallback: download print-ready HTML dossier directly
        const blob = new Blob([html], { type: "text/html;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${(report.metadata?.reportId || "JSE_Report")}.html`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    return html;
}

// ─── MULTI-WORKSHEET EXCEL WORKBOOK GENERATOR (SPREADSHEETML .XLS) ────────────
function sanitizeSheetName(name, fallbackIdx) {
    const clean = String(name || `Sheet_${fallbackIdx}`).replace(/[\\/?*\[\]:]/g, "_").slice(0, 31);
    return clean || `Sheet_${fallbackIdx}`;
}

export function buildMultiSheetExcelWorkbook(report) {
    const m = report.metadata || {};
    const exec = report.executiveSummary || {};

    const metaSheet = {
        name: "Report_Metadata",
        headers: ["Field", "Value"],
        rows: [
            ["Platform", m.branding?.platformName || "JSE ETF Analyzer"],
            ["Report ID", m.reportId || ""],
            ["Report Type", m.reportTypeLabel || m.reportType || ""],
            ["Title", m.title || ""],
            ["Generated Date", m.generatedDateLabel || m.generatedAt || ""],
            ["Reporting Period", m.reportingPeriod || ""],
            ["Executive Headline", exec.headline || ""],
            ["Executive Summary", exec.narrative || ""],
            ["Methodology", m.methodology || ""],
            ["Data Sources", (m.dataSources || []).join("; ")],
            ["Investment Disclaimer", m.disclaimer || ""]
        ]
    };

    const allSheets = [metaSheet, ...(report.excelSheets || [])];

    const worksheetsXml = allSheets.map((sheet, idx) => {
        const sName = sanitizeSheetName(sheet.name, idx + 1);
        const hdrRow = `<Row>${(sheet.headers || []).map(h => `<Cell ss:StyleID="hdr"><Data ss:Type="String">${xmlEsc(h)}</Data></Cell>`).join("")}</Row>`;
        const dataRows = (sheet.rows || []).map(r => `<Row>${r.map(val => {
            const isNum = typeof val === "number" && Number.isFinite(val);
            return `<Cell><Data ss:Type="${isNum ? "Number" : "String"}">${xmlEsc(isNum ? val : (val ?? ""))}</Data></Cell>`;
        }).join("")}</Row>`).join("\n      ");

        return ` <Worksheet ss:Name="${xmlEsc(sName)}">
  <Table>
      ${hdrRow}
      ${dataRows}
  </Table>
 </Worksheet>`;
    }).join("\n");

    return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="hdr">
   <Font ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#0F172A" ss:Pattern="Solid"/>
  </Style>
 </Styles>
${worksheetsXml}
</Workbook>`;
}

export function exportReportToExcel(report) {
    const xml = buildMultiSheetExcelWorkbook(report);
    if (typeof document !== "undefined") {
        const blob = new Blob([xml], { type: "application/vnd.ms-excel;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${report.metadata?.reportId || "JSE_Investment_Report"}.xls`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    return xml;
}

// ─── SAVED REPORTS ARCHIVE (USER-SCOPED & ENCRYPTED VIA LOCALVAULT) ───────────
function getArchiveKey() {
    return `${KEY_SAVED_REPORTS}_${getScopedUserId()}`;
}

export function getSavedReports() {
    try {
        if (typeof localStorage === "undefined") return [];
        const raw = localStorage.getItem(getArchiveKey());
        const list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? list : [];
    } catch {
        return [];
    }
}

export function saveReportSnapshot(report) {
    if (!report || !report.metadata) return null;
    const list = getSavedReports();
    const id = report.metadata.reportId || `RPT-${Date.now()}`;
    const entry = {
        id,
        savedAt: new Date().toISOString(),
        reportType: report.metadata.reportType,
        reportTypeLabel: report.metadata.reportTypeLabel,
        title: report.metadata.title,
        reportingPeriod: report.metadata.reportingPeriod,
        report
    };
    const filtered = list.filter(x => x.id !== id);
    filtered.unshift(entry);
    const trimmed = filtered.slice(0, 30);
    try {
        if (typeof localStorage !== "undefined") {
            localStorage.setItem(getArchiveKey(), JSON.stringify(trimmed));
        }
    } catch (_) {}
    return entry;
}

export function deleteSavedReport(reportId) {
    const list = getSavedReports().filter(x => x.id !== reportId);
    try {
        if (typeof localStorage !== "undefined") {
            localStorage.setItem(getArchiveKey(), JSON.stringify(list));
        }
    } catch (_) {}
    return list;
}
