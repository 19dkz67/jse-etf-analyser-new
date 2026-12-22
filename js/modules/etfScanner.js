/**
 * js/modules/etfScanner.js
 * DISCOVER -> Advanced ETF Opportunity Scanner 2.0
 * Adapted from `jse ai agents` OpportunityRadarView.tsx and tailored for JSE ETFs:
 *   - Configurable 10-Factor Opportunity Scoring (auto-normalized to 100%)
 *   - Independent 10-Factor Risk Assessment Score (Low / Moderate / Elevated / High)
 *   - 7-Tier Analytical Opportunity Classifications (Strong Buy Candidate -> Avoid)
 *   - 6 Strategy Presets, 12 Institutional ETF Filters, Saved Custom Scans
 *   - Live Moneyweb + Sharenet SENS integration & Technical Signal Scanner
 *   - Detailed 10x10 Factor Explanation Modal + Workflow Handoffs (Compare, Builder, Optimizer, CSV)
 */

import { state, saveCustomAllocations, saveCompareList } from "../core/state.js";
import { escapeHtml, safeHttpUrl } from "../core/utils.js";

const SAVED_SCANS_KEY = "jse_etf_scanner_saved_screens_v1";

const SCANNER_PRESETS = [
    {
        id: "top-leaders",
        name: "Top Opportunity Leaders",
        icon: "trophy",
        desc: "Score ≥ 66 · Risk ≤ 55",
        filters: { min_score: "66", max_risk_score: "55" }
    },
    {
        id: "momentum-breakouts",
        name: "Momentum Breakouts",
        icon: "trending-up",
        desc: "Above SMA50 & SMA200",
        filters: { technical_signal: "bullish_stack", min_score: "58" }
    },
    {
        id: "low-cost-core",
        name: "Low-Cost Core Accumulators",
        icon: "gem",
        desc: "TER ≤ 0.30% · Score ≥ 60",
        filters: { max_ter: "0.30", min_score: "60" }
    },
    {
        id: "income-radar",
        name: "High-Yield Income Radar",
        icon: "coins",
        desc: "Yield ≥ 4.0% · Risk ≤ 58",
        filters: { min_yield: "4.0", max_risk_score: "58" }
    },
    {
        id: "reg28-domestic",
        name: "Reg 28 Domestic Winners",
        icon: "shield-check",
        desc: "SA Domestic · Score ≥ 58",
        filters: { reg28: "domestic", min_score: "58" }
    },
    {
        id: "global-hedge",
        name: "Global & Rand-Hedge",
        icon: "globe",
        desc: "Offshore · Bullish Trend",
        filters: { reg28: "offshore", technical_signal: "bullish_stack" }
    }
];

const CLASSIFICATIONS = [
    "all",
    "Strong Buy Candidate",
    "Buy Candidate",
    "Accumulate",
    "Watch",
    "Neutral",
    "Reduce",
    "Avoid"
];

const CLASSIFICATION_STYLES = {
    "Strong Buy Candidate": { bg: "rgba(46, 194, 130,0.22)", border: "rgba(46, 194, 130,0.55)", color: "#2ec282" },
    "Buy Candidate":        { bg: "rgba(46, 194, 130,0.13)", border: "rgba(46, 194, 130,0.38)", color: "#6ee7b7" },
    "Accumulate":           { bg: "rgba(212, 168, 75,0.14)",  border: "rgba(212, 168, 75,0.40)",  color: "#d4a84b" },
    "Watch":                { bg: "rgba(56,189,248,0.14)", border: "rgba(56,189,248,0.35)", color: "#38bdf8" },
    "Neutral":              { bg: "rgba(148,163,184,0.14)",border: "rgba(148,163,184,0.30)",color: "#cbd5e1" },
    "Reduce":               { bg: "rgba(245,158,11,0.15)", border: "rgba(245,158,11,0.40)", color: "#fbbf24" },
    "Avoid":                { bg: "rgba(229, 86, 97,0.18)",  border: "rgba(229, 86, 97,0.45)",  color: "#e55661" }
};

const RISK_STYLES = {
    "Low":      { bg: "rgba(46, 194, 130,0.14)", border: "rgba(46, 194, 130,0.38)", color: "#2ec282" },
    "Moderate": { bg: "rgba(212, 168, 75,0.12)",  border: "rgba(212, 168, 75,0.35)",  color: "#38bdf8" },
    "Elevated": { bg: "rgba(245,158,11,0.15)", border: "rgba(245,158,11,0.40)", color: "#fbbf24" },
    "High":     { bg: "rgba(229, 86, 97,0.16)",  border: "rgba(229, 86, 97,0.42)",  color: "#e55661" }
};

const DEFAULT_FILTERS = {
    asset_class: "all",
    issuer: "all",
    classification: "all",
    risk_tolerance: "all",
    reg28: "all",
    technical_signal: "all",
    min_score: "",
    max_risk_score: "",
    max_ter: "",
    min_yield: "",
    min_liquidity_m: "",
    search: ""
};

let scannerState = {
    loading: false,
    error: null,
    opportunities: [],
    totalScanned: 0,
    summary: null,
    facets: { asset_classes: [], issuers: [] },
    weights: {},
    factorLabels: {},
    disclaimer: "Analytical ETF classifications based on historical/EOD JSE evidence — not financial advice.",
    filters: { ...DEFAULT_FILTERS },
    activePresetId: null,
    showWeights: false,
    sortBy: "opportunity_score",
    sortDir: "desc",
    selectedTicker: null,
    hasLoadedOnce: false
};

function loadSavedScans() {
    try {
        const raw = localStorage.getItem(SAVED_SCANS_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
        return [];
    }
}

function persistSavedScans(list) {
    try {
        localStorage.setItem(SAVED_SCANS_KEY, JSON.stringify(list.slice(0, 12)));
    } catch (_) {}
}

function fmtSigned(val, suffix = "%", dec = 1) {
    if (val === null || val === undefined || isNaN(val)) return "—";
    const n = Number(val);
    return `${n >= 0 ? "+" : ""}${n.toFixed(dec)}${suffix}`;
}

function fmtAdtv(adtvZar) {
    if (!adtvZar || isNaN(adtvZar)) return "—";
    if (adtvZar >= 1_000_000) return `R ${(adtvZar / 1_000_000).toFixed(1)}m`;
    if (adtvZar >= 1_000) return `R ${(adtvZar / 1_000).toFixed(0)}k`;
    return `R ${Math.round(adtvZar)}`;
}

async function fetchScannerOpportunities(forceRefresh = false) {
    scannerState.loading = true;
    scannerState.error = null;
    renderScannerDom();

    try {
        const params = new URLSearchParams();
        const f = scannerState.filters;
        if (f.asset_class && f.asset_class !== "all") params.set("asset_class", f.asset_class);
        if (f.issuer && f.issuer !== "all") params.set("issuer", f.issuer);
        if (f.classification && f.classification !== "all") params.set("classification", f.classification);
        if (f.risk_tolerance && f.risk_tolerance !== "all") params.set("risk_tolerance", f.risk_tolerance);
        if (f.reg28 && f.reg28 !== "all") params.set("reg28", f.reg28);
        if (f.technical_signal && f.technical_signal !== "all") params.set("technical_signal", f.technical_signal);
        if (f.min_score !== "") params.set("min_score", f.min_score);
        if (f.max_risk_score !== "") params.set("max_risk_score", f.max_risk_score);
        if (f.max_ter !== "") params.set("max_ter", f.max_ter);
        if (f.min_yield !== "") params.set("min_yield", f.min_yield);
        if (f.min_liquidity_m !== "") params.set("min_liquidity_m", f.min_liquidity_m);
        if (f.search.trim()) params.set("search", f.search.trim());
        if (forceRefresh) params.set("refresh", "true");

        const res = await fetch(`/api/etf-scanner/opportunities?${params.toString()}`);
        if (!res.ok) throw new Error(`Scanner API HTTP ${res.status}`);
        const data = await res.json();

        scannerState.opportunities = Array.isArray(data.opportunities) ? data.opportunities : [];
        scannerState.totalScanned = data.total_scanned ?? scannerState.opportunities.length;
        scannerState.summary = data.summary || null;
        if (data.facets) scannerState.facets = data.facets;
        if (data.factor_labels) scannerState.factorLabels = data.factor_labels;
        if (data.analytical_disclaimer) scannerState.disclaimer = data.analytical_disclaimer;
        if (data.weights && Object.keys(scannerState.weights).length === 0) {
            const pctMap = {};
            Object.entries(data.weights).forEach(([k, v]) => {
                pctMap[k] = Math.round(Number(v) * 100);
            });
            scannerState.weights = pctMap;
        }
        scannerState.hasLoadedOnce = true;
    } catch (err) {
        scannerState.error = err.message || "Failed to execute ETF Opportunity Scanner";
    } finally {
        scannerState.loading = false;
        renderScannerDom();
    }
}

function getSortedOpportunities() {
    const list = [...scannerState.opportunities];
    const key = scannerState.sortBy;
    const mult = scannerState.sortDir === "asc" ? 1 : -1;
    list.sort((a, b) => {
        if (key === "ticker") return mult * String(a.ticker || "").localeCompare(String(b.ticker || ""));
        const va = a[key] ?? (mult > 0 ? Infinity : -Infinity);
        const vb = b[key] ?? (mult > 0 ? Infinity : -Infinity);
        return mult * (Number(va) - Number(vb));
    });
    return list;
}

function exportScannerCsv() {
    const rows = getSortedOpportunities();
    if (rows.length === 0) return;
    const headers = [
        "Ticker", "Name", "Issuer", "Asset Class", "Reg 28",
        "Opportunity Score", "Classification", "Evidence Coverage (%)",
        "Risk Score", "Risk Level", "Net TER (%)", "1M (%)", "1Y (%)",
        "Alpha vs Top40 (%)", "Sharpe", "RSI(14)", "Technical Signal",
        "Yield (%)", "ADTV (ZAR)"
    ];
    const csvLines = [headers.join(",")];
    rows.forEach(r => {
        csvLines.push([
            r.ticker,
            `"${String(r.name || "").replace(/"/g, '""')}"`,
            `"${String(r.issuer || "").replace(/"/g, '""')}"`,
            `"${String(r.asset_class || "")}"`,
            `"${String(r.reg28_status || "")}"`,
            r.opportunity_score,
            `"${r.classification}"`,
            r.evidence_coverage_pct,
            r.risk_score,
            r.risk_level,
            r.ter_pct ?? "",
            r.r1m_pct ?? "",
            r.r1y_pct ?? "",
            r.rs_1y_vs_top40 ?? "",
            r.sharpe_ratio ?? "",
            r.rsi_14 ?? "",
            `"${r.technical_signal}"`,
            r.yield_pct ?? "",
            r.adtv_zar ?? ""
        ].join(","));
    });
    const blob = new Blob([csvLines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `jse_etf_opportunity_scanner_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function renderExplanationModalHtml(item) {
    if (!item) return "";
    const clsStyle = CLASSIFICATION_STYLES[item.classification] || CLASSIFICATION_STYLES.Neutral;
    const rskStyle = RISK_STYLES[item.risk_level] || RISK_STYLES.Moderate;

    const oppBars = (item.factor_breakdown || []).map(f => {
        const sc = f.score !== null ? f.score : 0;
        const barCol = sc >= 72 ? "#2ec282" : (sc >= 52 ? "#d4a84b" : (sc >= 38 ? "#fbbf24" : "#e55661"));
        return `
            <div class="scanner-modal-subcard" style="padding: 8px 10px; border-radius: 7px;">
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px; font-size: 11px;">
                    <span style="font-weight: 700; color: var(--text-primary);">${escapeHtml(f.label)}</span>
                    <span style="font-family: monospace; font-weight: 800; color: ${f.status === 'available' ? barCol : 'var(--text-secondary)'};">
                        ${f.status === "available" ? `${f.score}/100` : "N/A"}
                        <span style="font-size: 9.5px; opacity: 0.8; font-weight: 600;">(${f.effective_weight_pct}% wt)</span>
                    </span>
                </div>
                <div style="height: 5px; background: rgba(148,163,184,0.2); border-radius: 4px; overflow: hidden; margin-bottom: 4px;">
                    <div style="width: ${f.status === 'available' ? sc : 0}%; height: 100%; background: ${barCol}; border-radius: 4px;"></div>
                </div>
                <div style="font-size: 10px; color: var(--text-secondary);">${escapeHtml(f.detail || "")}</div>
            </div>
        `;
    }).join("");

    const riskBars = (item.risk_breakdown || []).map(f => {
        const sc = f.score !== null ? f.score : 0;
        const barCol = sc < 35 ? "#2ec282" : (sc < 55 ? "#38bdf8" : (sc < 72 ? "#fbbf24" : "#e55661"));
        return `
            <div class="scanner-modal-subcard" style="padding: 8px 10px; border-radius: 7px;">
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px; font-size: 11px;">
                    <span style="font-weight: 700; color: var(--text-primary);">${escapeHtml(f.label)}</span>
                    <span style="font-family: monospace; font-weight: 800; color: ${f.status === 'available' ? barCol : 'var(--text-secondary)'};">
                        ${f.status === "available" ? `${f.score}/100` : "N/A"}
                    </span>
                </div>
                <div style="height: 5px; background: rgba(148,163,184,0.2); border-radius: 4px; overflow: hidden; margin-bottom: 4px;">
                    <div style="width: ${f.status === 'available' ? sc : 0}%; height: 100%; background: ${barCol}; border-radius: 4px;"></div>
                </div>
                <div style="font-size: 10px; color: var(--text-secondary);">${escapeHtml(f.detail || "")}</div>
            </div>
        `;
    }).join("");

    const sensItems = (item.sens_signals && item.sens_signals.recentItems) || [];
    const sensHtml = sensItems.length > 0
        ? sensItems.map(s => `
            <a href="${safeHttpUrl(s.url, 'https://www.moneyweb.co.za/mny_sens/')}" target="_blank" rel="noopener noreferrer"
               style="display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 6px; background: rgba(56,189,248,0.08); border: 1px solid rgba(56,189,248,0.22); text-decoration: none; color: var(--text-primary); font-size: 11px;">
                <div style="min-width: 0;">
                    <span style="font-weight: 800; color: var(--accent); margin-right: 6px;">${escapeHtml(s.ticker)}</span>
                    <span style="font-size: 9.5px; color: var(--text-secondary); margin-right: 6px;">[${escapeHtml(s.relation)}]</span>
                    <span>${escapeHtml(s.headline)}</span>
                </div>
                <span style="font-size: 10px; color: var(--text-secondary); white-space: nowrap;">${escapeHtml(s.date || "")}</span>
            </a>
        `).join("")
        : `<div class="scanner-modal-subcard" style="font-size: 11px; color: var(--text-secondary); padding: 8px 10px; border-radius: 6px;">No active live SENS notices matched this ETF or its top holdings.</div>`;

    return `
        <div id="etf-scanner-modal-backdrop" style="position: fixed; inset: 0; width: 100vw; height: 100vh; background: rgba(2, 6, 23, 0.78); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); z-index: 99999; display: flex; align-items: center; justify-content: center; padding: 20px; box-sizing: border-box;">
            <div class="scanner-modal-card" style="width: min(1080px, 100%); max-height: 88vh; overflow-y: auto; border: 1px solid rgba(212, 168, 75,0.38); border-radius: 14px; padding: 20px; box-shadow: 0 24px 60px rgba(0,0,0,0.72); display: flex; flex-direction: column; gap: 16px;">
                <!-- Modal Header -->
                <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; border-bottom: 1px solid var(--border-color); padding-bottom: 12px;">
                    <div>
                        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                            <span style="font-size: 18px; font-weight: 900; color: var(--accent); font-family: monospace;">${escapeHtml(item.ticker)}</span>
                            <span style="font-size: 14px; font-weight: 700; color: var(--text-primary);">${escapeHtml(item.name)}</span>
                            <span style="padding: 3px 9px; border-radius: 6px; font-size: 10.5px; font-weight: 800; background: ${clsStyle.bg}; border: 1px solid ${clsStyle.border}; color: ${clsStyle.color};">${escapeHtml(item.classification)}</span>
                            <span style="padding: 3px 9px; border-radius: 6px; font-size: 10.5px; font-weight: 800; background: ${rskStyle.bg}; border: 1px solid ${rskStyle.border}; color: ${rskStyle.color};">Risk: ${item.risk_score}/100 (${escapeHtml(item.risk_level)})</span>
                        </div>
                        <div style="font-size: 11px; color: var(--text-muted); margin-top: 4px;">
                            ${escapeHtml(item.issuer)} &bull; ${escapeHtml(item.asset_class)} &bull; ${escapeHtml(item.reg28_status)} &bull; Evidence Coverage: <strong style="color: var(--accent);">${item.evidence_coverage_pct}%</strong>
                        </div>
                    </div>
                    <button type="button" id="btn-close-scanner-modal" style="background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-primary); border-radius: 6px; padding: 6px 10px; cursor: pointer; font-size: 12px; font-weight: 700;">✕ Close</button>
                </div>

                <!-- Technical & Valuation Snapshot Strip -->
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px;">
                    <div class="scanner-modal-subcard" style="padding: 8px 10px; border-radius: 8px; border-color: rgba(212, 168, 75,0.3);">
                        <div style="font-size: 9.5px; color: var(--text-secondary); text-transform: uppercase;">Opportunity Score</div>
                        <div style="font-size: 17px; font-weight: 900; color: var(--accent); font-family: monospace;">${item.opportunity_score} / 100</div>
                    </div>
                    <div class="scanner-modal-subcard" style="padding: 8px 10px; border-radius: 8px;">
                        <div style="font-size: 9.5px; color: var(--text-secondary); text-transform: uppercase;">Net TER / Yield</div>
                        <div style="font-size: 13px; font-weight: 800; color: var(--text-primary); font-family: monospace;">${item.ter_pct !== null ? item.ter_pct.toFixed(2) + "%" : "—"} / ${item.yield_pct !== null ? item.yield_pct.toFixed(1) + "%" : "—"}</div>
                    </div>
                    <div class="scanner-modal-subcard" style="padding: 8px 10px; border-radius: 8px;">
                        <div style="font-size: 9.5px; color: var(--text-secondary); text-transform: uppercase;">1Y Return / Alpha</div>
                        <div style="font-size: 13px; font-weight: 800; color: ${(item.r1y_pct || 0) >= 0 ? '#2ec282' : '#e55661'}; font-family: monospace;">${fmtSigned(item.r1y_pct)} (${fmtSigned(item.rs_1y_vs_top40)})</div>
                    </div>
                    <div class="scanner-modal-subcard" style="padding: 8px 10px; border-radius: 8px;">
                        <div style="font-size: 9.5px; color: var(--text-secondary); text-transform: uppercase;">Sharpe / Beta</div>
                        <div style="font-size: 13px; font-weight: 800; color: var(--text-primary); font-family: monospace;">${item.sharpe_ratio ?? "—"} / ${item.beta_top40 ?? "—"}</div>
                    </div>
                    <div class="scanner-modal-subcard" style="padding: 8px 10px; border-radius: 8px;">
                        <div style="font-size: 9.5px; color: var(--text-secondary); text-transform: uppercase;">RSI(14) / Max DD</div>
                        <div style="font-size: 13px; font-weight: 800; color: var(--text-primary); font-family: monospace;">${item.rsi_14 ?? "—"} / ${item.max_drawdown_pct !== null ? "-" + item.max_drawdown_pct + "%" : "—"}</div>
                    </div>
                    <div class="scanner-modal-subcard" style="padding: 8px 10px; border-radius: 8px;">
                        <div style="font-size: 9.5px; color: var(--text-secondary); text-transform: uppercase;">Technical Signal</div>
                        <div style="font-size: 12px; font-weight: 800; color: #38bdf8;">${escapeHtml(item.technical_signal)}</div>
                    </div>
                </div>

                <!-- 10-Factor Opportunity vs 10-Factor Risk Side-by-Side -->
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: 16px;">
                    <div style="display: flex; flex-direction: column; gap: 8px;">
                        <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: var(--accent);">10-Factor Opportunity Breakdown (Higher = Stronger)</div>
                        ${oppBars}
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 8px;">
                        <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: #fbbf24;">10-Factor Independent Risk Breakdown (Higher = Riskier)</div>
                        ${riskBars}
                    </div>
                </div>

                <!-- Live SENS Constituent Disclosures -->
                <div style="display: flex; flex-direction: column; gap: 6px;">
                    <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: #38bdf8;">Live Moneyweb &amp; Sharenet SENS Disclosures</div>
                    ${sensHtml}
                </div>

                <!-- Action Handoff Footer -->
                <div style="display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; border-top: 1px solid var(--border-color); padding-top: 12px;">
                    <button type="button" class="btn-modal-scanner-action" data-action="research" data-ticker="${escapeHtml(item.ticker)}" style="padding: 7px 14px; border-radius: 6px; background: rgba(212, 168, 75,0.16); border: 1px solid rgba(212, 168, 75,0.42); color: #d8b4fe; font-size: 11.5px; font-weight: 800; cursor: pointer;">Open in AI Research Desk</button>
                    <button type="button" class="btn-modal-scanner-action" data-action="compare" data-ticker="${escapeHtml(item.ticker)}" style="padding: 7px 14px; border-radius: 6px; background: rgba(212, 168, 75,0.12); border: 1px solid rgba(212, 168, 75,0.35); color: var(--accent); font-size: 11.5px; font-weight: 700; cursor: pointer;">Compare ETF</button>
                    <button type="button" class="btn-modal-scanner-action" data-action="analytics" data-ticker="${escapeHtml(item.ticker)}" style="padding: 7px 14px; border-radius: 6px; background: rgba(56,189,248,0.14); border: 1px solid rgba(56,189,248,0.35); color: #38bdf8; font-size: 11.5px; font-weight: 700; cursor: pointer;">Deep Dive Analytics</button>
                    <button type="button" class="btn-modal-scanner-action" data-action="builder" data-ticker="${escapeHtml(item.ticker)}" style="padding: 7px 14px; border-radius: 6px; background: linear-gradient(135deg, #d4a84b, #b88b31); border: none; color: #000; font-size: 11.5px; font-weight: 800; cursor: pointer;">+ Add to Portfolio Builder</button>
                </div>
            </div>
        </div>
    `;
}

function renderScannerDom() {
    const container = document.getElementById("scanner-panel");
    if (!container) return;

    const sorted = getSortedOpportunities();
    const sum = scannerState.summary || {};
    const f = scannerState.filters;
    const savedScans = loadSavedScans();
    const weightEntries = Object.entries(scannerState.weights);
    const weightSum = weightEntries.reduce((acc, [, v]) => acc + (Number(v) || 0), 0);

    const presetsHtml = SCANNER_PRESETS.map(p => {
        const active = scannerState.activePresetId === p.id;
        return `
            <button type="button" class="scanner-preset-btn" data-preset="${p.id}"
                style="padding: 7px 12px; border-radius: 8px; font-size: 11px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: all 0.2s ease; background: ${active ? 'rgba(212, 168, 75,0.16)' : 'rgba(255,255,255,0.03)'}; border: 1px solid ${active ? 'rgba(212, 168, 75,0.5)' : 'var(--border-color)'}; color: ${active ? '#d4a84b' : 'var(--text-secondary)'};">
                <i data-lucide="${p.icon}" style="width: 13px; height: 13px;"></i>
                <span>${p.name}</span>
                <span style="font-size: 9.5px; opacity: 0.72;">(${p.desc})</span>
            </button>
        `;
    }).join("");

    const savedScansHtml = savedScans.length > 0
        ? savedScans.map((sc, idx) => `
            <span style="display: inline-flex; align-items: center; gap: 5px; padding: 4px 8px; border-radius: 6px; background: rgba(212, 168, 75,0.12); border: 1px solid rgba(212, 168, 75,0.3); font-size: 10.5px; color: #d8b4fe;">
                <button type="button" class="btn-load-saved-scan" data-idx="${idx}" style="background: none; border: none; color: inherit; font-weight: 700; cursor: pointer; padding: 0;">${escapeHtml(sc.name)}</button>
                <button type="button" class="btn-del-saved-scan" data-idx="${idx}" style="background: none; border: none; color: #e55661; cursor: pointer; padding: 0 2px; font-size: 10px;" title="Delete saved scan">✕</button>
            </span>
        `).join("")
        : `<span style="font-size: 10.5px; color: var(--text-muted);">No saved custom scans yet — configure filters and click "Save Scan".</span>`;

    const weightsPanelHtml = scannerState.showWeights ? `
        <div style="padding: 16px; border-radius: 10px; border: 1px solid rgba(212, 168, 75,0.35); background: rgba(212, 168, 75,0.04); display: flex; flex-direction: column; gap: 12px;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; border-bottom: 1px solid var(--border-color); padding-bottom: 10px;">
                <div>
                    <div style="font-size: 11.5px; font-weight: 800; color: var(--accent); text-transform: uppercase;">Configurable 10-Factor ETF Opportunity Weights (Auto-Normalized to 100%)</div>
                    <div style="font-size: 10.5px; color: var(--text-muted);">Current slider sum: <strong id="scanner-weight-sum" style="color: ${weightSum === 100 ? '#2ec282' : '#fbbf24'};">${weightSum}%</strong> (missing evidence factors are dynamically re-normalized, never zeroed).</div>
                </div>
                <div style="display: flex; gap: 8px;">
                    <button type="button" id="btn-scanner-reset-weights" style="padding: 6px 10px; border-radius: 6px; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-secondary); font-size: 11px; font-weight: 700; cursor: pointer;">Reset Defaults</button>
                    <button type="button" id="btn-scanner-apply-weights" style="padding: 6px 12px; border-radius: 6px; background: var(--accent); border: none; color: #000; font-size: 11px; font-weight: 800; cursor: pointer;">Apply &amp; Rescore</button>
                </div>
            </div>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 10px;">
                ${weightEntries.map(([k, val]) => `
                    <div class="scanner-modal-subcard" style="padding: 8px 10px; border-radius: 8px;">
                        <div style="display: flex; justify-content: space-between; font-size: 10.5px; margin-bottom: 4px;">
                            <span style="color: var(--text-primary); font-weight: 600;">${escapeHtml(scannerState.factorLabels[k] || k)}</span>
                            <span class="scanner-weight-val" data-wkey="${k}" style="color: var(--accent); font-family: monospace; font-weight: 800;">${val}%</span>
                        </div>
                        <input type="range" class="scanner-weight-slider" data-wkey="${k}" min="0" max="40" step="1" value="${val}" style="width: 100%; accent-color: var(--accent); cursor: pointer;">
                    </div>
                `).join("")}
            </div>
        </div>
    ` : "";

    const rowsHtml = sorted.map(item => {
        const clsStyle = CLASSIFICATION_STYLES[item.classification] || CLASSIFICATION_STYLES.Neutral;
        const rskStyle = RISK_STYLES[item.risk_level] || RISK_STYLES.Moderate;
        const scoreColor = item.opportunity_score >= 70 ? "#2ec282" : (item.opportunity_score >= 55 ? "#d4a84b" : (item.opportunity_score >= 42 ? "#fbbf24" : "#e55661"));
        const isWatched = typeof window.isTickerInWatchlist === "function" && window.isTickerInWatchlist(item.ticker);
        const isCompared = Array.isArray(window.selectedEtfs) && window.selectedEtfs.includes(item.ticker);

        const chips = [
            ...(item.catalysts || []).slice(0, 2).map(c => `<span style="font-size: 9px; padding: 1px 6px; border-radius: 4px; background: rgba(46, 194, 130,0.12); color: #2ec282; border: 1px solid rgba(46, 194, 130,0.28); white-space: nowrap;">${escapeHtml(c)}</span>`),
            ...(item.warnings || []).slice(0, 1).map(w => `<span style="font-size: 9px; padding: 1px 6px; border-radius: 4px; background: rgba(245,158,11,0.12); color: #fbbf24; border: 1px solid rgba(245,158,11,0.28); white-space: nowrap;">${escapeHtml(w)}</span>`)
        ].join(" ");

        return `
            <tr class="scanner-row" data-ticker="${escapeHtml(item.ticker)}" style="border-bottom: 1px solid rgba(255,255,255,0.05); font-size: 11.5px; cursor: pointer; transition: background 0.15s ease;">
                <td style="padding: 10px 10px; white-space: nowrap;">
                    <div style="display: flex; align-items: center; gap: 6px;">
                        <button type="button" class="btn-watchlist-toggle ${isWatched ? 'is-watching' : ''}" data-watchlist-ticker="${escapeHtml(item.ticker)}" onclick="event.stopPropagation(); window.toggleWatchlist && window.toggleWatchlist('${escapeHtml(item.ticker)}');" title="${isWatched ? 'Remove from Watchlist' : 'Add to Watchlist'}" style="background: none; border: none; padding: 0; cursor: pointer;">
                            <i data-lucide="star" style="width: 13px; height: 13px; fill: ${isWatched ? '#f59e0b' : 'none'}; color: ${isWatched ? '#f59e0b' : 'var(--text-muted)'};"></i>
                        </button>
                        <div>
                            <div style="font-weight: 800; color: var(--accent); font-family: monospace;">${escapeHtml(item.ticker)}</div>
                            <div style="font-size: 9.5px; color: var(--text-muted);">${escapeHtml(item.issuer)}</div>
                        </div>
                    </div>
                </td>
                <td style="padding: 10px 10px; max-width: 240px;">
                    <div style="font-weight: 700; color: var(--text-primary); line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
                    <div style="display: flex; gap: 4px; flex-wrap: wrap; margin-top: 4px;">
                        <span style="font-size: 9px; padding: 1px 6px; border-radius: 4px; background: rgba(212, 168, 75,0.08); color: var(--accent); border: 1px solid rgba(212, 168, 75,0.22);">${escapeHtml(item.asset_class)}</span>
                        ${chips}
                    </div>
                </td>
                <td style="padding: 10px 10px; white-space: nowrap;">
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <span style="font-size: 13.5px; font-weight: 900; font-family: monospace; color: ${scoreColor};">${item.opportunity_score.toFixed(1)}</span>
                        <div style="width: 52px; height: 6px; border-radius: 4px; background: rgba(255,255,255,0.08); overflow: hidden;">
                            <div style="width: ${item.opportunity_score}%; height: 100%; background: ${scoreColor};"></div>
                        </div>
                    </div>
                    <div style="font-size: 9px; color: var(--text-muted); margin-top: 2px;">${item.evidence_coverage_pct}% evidence</div>
                </td>
                <td style="padding: 10px 10px; white-space: nowrap;">
                    <span style="display: inline-block; padding: 3px 8px; border-radius: 5px; font-size: 10px; font-weight: 800; background: ${clsStyle.bg}; border: 1px solid ${clsStyle.border}; color: ${clsStyle.color};">${escapeHtml(item.classification)}</span>
                </td>
                <td style="padding: 10px 10px; white-space: nowrap;">
                    <span style="display: inline-block; padding: 3px 8px; border-radius: 5px; font-size: 10px; font-weight: 800; background: ${rskStyle.bg}; border: 1px solid ${rskStyle.border}; color: ${rskStyle.color}; font-family: monospace;">${item.risk_score.toFixed(0)} · ${escapeHtml(item.risk_level)}</span>
                </td>
                <td style="padding: 10px 10px; font-family: monospace; font-weight: 700; color: ${(item.ter_pct ?? 1) <= 0.30 ? '#2ec282' : '#fbbf24'}; white-space: nowrap;">${item.ter_pct !== null ? item.ter_pct.toFixed(2) + "%" : "—"}</td>
                <td style="padding: 10px 10px; font-family: monospace; white-space: nowrap;">
                    <div style="font-weight: 800; color: ${(item.r1y_pct ?? 0) >= 0 ? '#2ec282' : '#e55661'};">${fmtSigned(item.r1y_pct)}</div>
                    <div style="font-size: 9.5px; color: ${(item.rs_1y_vs_top40 ?? 0) >= 0 ? '#38bdf8' : 'var(--text-muted)'};">α ${fmtSigned(item.rs_1y_vs_top40)}</div>
                </td>
                <td style="padding: 10px 10px; font-family: monospace; white-space: nowrap;">
                    <div style="font-weight: 700; color: var(--text-primary);">${escapeHtml(item.technical_signal)}</div>
                    <div style="font-size: 9.5px; color: var(--text-muted);">RSI ${item.rsi_14 ?? "—"} · Sh ${item.sharpe_ratio ?? "—"}</div>
                </td>
                <td style="padding: 10px 10px; font-family: monospace; white-space: nowrap;">
                    <div style="font-weight: 700; color: #d8b4fe;">${item.yield_pct !== null ? item.yield_pct.toFixed(1) + "%" : "—"}</div>
                    <div style="font-size: 9.5px; color: var(--text-muted);">${fmtAdtv(item.adtv_zar)}</div>
                </td>
                <td style="padding: 10px 10px; text-align: right; white-space: nowrap;" onclick="event.stopPropagation();">
                    <div style="display: inline-flex; align-items: center; gap: 5px;">
                        <button type="button" class="btn-scanner-inspect" data-ticker="${escapeHtml(item.ticker)}" style="padding: 4px 8px; border-radius: 5px; background: rgba(212, 168, 75,0.12); border: 1px solid rgba(212, 168, 75,0.35); color: var(--accent); font-size: 10px; font-weight: 700; cursor: pointer;" title="Inspect 10-Factor Opportunity &amp; Risk Breakdown">Inspect</button>
                        <button type="button" class="btn-scanner-compare" data-ticker="${escapeHtml(item.ticker)}" style="padding: 4px 7px; border-radius: 5px; background: ${isCompared ? 'rgba(212, 168, 75,0.2)' : 'rgba(255,255,255,0.05)'}; border: 1px solid ${isCompared ? '#d4a84b' : 'var(--border-color)'}; color: ${isCompared ? '#d4a84b' : 'var(--text-secondary)'}; font-size: 10px; font-weight: 700; cursor: pointer;" title="Compare ETF"><i data-lucide="${isCompared ? 'check' : 'arrow-left-right'}" style="width: 11px; height: 11px;"></i></button>
                        <button type="button" class="btn-scanner-builder" data-ticker="${escapeHtml(item.ticker)}" style="padding: 4px 7px; border-radius: 5px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-secondary); font-size: 10px; font-weight: 700; cursor: pointer;" title="Add to Portfolio Builder"><i data-lucide="plus" style="width: 11px; height: 11px;"></i></button>
                    </div>
                </td>
            </tr>
        `;
    }).join("");

    const selectedItem = scannerState.selectedTicker
        ? scannerState.opportunities.find(o => o.ticker === scannerState.selectedTicker)
        : null;

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 14px; width: 100%; box-sizing: border-box; color: var(--text-primary);">
            <!-- Header -->
            <div class="panel-header" style="border-bottom: 1px solid var(--border-color); padding: 0 0 14px 0; flex-wrap: wrap; gap: 12px;">
                <div class="panel-title-group">
                    <i data-lucide="radar" class="panel-title-icon" style="color: var(--accent); width: 24px; height: 24px;"></i>
                    <div>
                        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                            <h2 style="margin: 0; font-size: 16px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.4px;">ETF Opportunity Scanner 2.0</h2>
                            <span class="badge" style="background: rgba(212, 168, 75,0.12); border: 1px solid rgba(212, 168, 75,0.35); color: var(--accent); font-size: 10px; font-weight: 800;">10-FACTOR EVIDENCE ENGINE &bull; INDEPENDENT RISK SCORE</span>
                        </div>
                        <span style="font-size: 11px; color: var(--text-secondary);">Ranks all JSE ETFs across 10 configurable opportunity factors + 10 independent risk factors with technicals, holdings HHI &amp; live SENS signals</span>
                    </div>
                </div>
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <button type="button" id="btn-scanner-toggle-weights" style="padding: 7px 12px; border-radius: 7px; background: ${scannerState.showWeights ? 'rgba(212, 168, 75,0.18)' : 'rgba(255,255,255,0.05)'}; border: 1px solid ${scannerState.showWeights ? 'rgba(212, 168, 75,0.5)' : 'var(--border-color)'}; color: var(--accent); font-size: 11px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;">
                        <i data-lucide="sliders" style="width: 13px; height: 13px;"></i> ${scannerState.showWeights ? "Hide Weights" : "Configure 10 Weights"}
                    </button>
                    <button type="button" id="btn-scanner-rescan" ${scannerState.loading ? "disabled" : ""} style="padding: 7px 13px; border-radius: 7px; background: linear-gradient(135deg, #d4a84b 0%, #b88b31 100%); border: none; color: #03101a; font-size: 11px; font-weight: 800; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; opacity: ${scannerState.loading ? '0.6' : '1'};">
                        <i data-lucide="refresh-cw" class="${scannerState.loading ? 'loading-icon-pulse' : ''}" style="width: 13px; height: 13px;"></i> ${scannerState.loading ? "Scanning..." : "Rescan Universe"}
                    </button>
                </div>
            </div>

            <!-- Executive KPI Strip -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(155px, 1fr)); gap: 10px;">
                <div class="scanner-kpi-card">
                    <div style="font-size: 9.5px; color: var(--text-secondary); text-transform: uppercase; font-weight: 700;">Matched / Scanned</div>
                    <div style="font-size: 15px; font-weight: 900; color: var(--accent); font-family: monospace;">${sorted.length} / ${scannerState.totalScanned} ETFs</div>
                </div>
                <div class="scanner-kpi-card">
                    <div style="font-size: 9.5px; color: var(--text-secondary); text-transform: uppercase; font-weight: 700;">Strong Buy / Buy</div>
                    <div style="font-size: 15px; font-weight: 900; color: #2ec282; font-family: monospace;">${(sum.strong_buy_count || 0) + (sum.buy_count || 0)} Candidates</div>
                </div>
                <div class="scanner-kpi-card">
                    <div style="font-size: 9.5px; color: var(--text-secondary); text-transform: uppercase; font-weight: 700;">Avg Opportunity / Risk</div>
                    <div style="font-size: 15px; font-weight: 900; color: var(--text-primary); font-family: monospace;">${sum.avg_opportunity_score ?? "—"} / ${sum.avg_risk_score ?? "—"}</div>
                </div>
                <div class="scanner-kpi-card">
                    <div style="font-size: 9.5px; color: var(--text-secondary); text-transform: uppercase; font-weight: 700;">STX40 1Y Benchmark</div>
                    <div style="font-size: 15px; font-weight: 900; color: #38bdf8; font-family: monospace;">${fmtSigned(sum.benchmark_stx40_1y)}</div>
                </div>
                <div class="scanner-kpi-card">
                    <div style="font-size: 9.5px; color: var(--text-secondary); text-transform: uppercase; font-weight: 700;">Live SENS Indexed</div>
                    <div style="font-size: 15px; font-weight: 900; color: #e2bc69; font-family: monospace;">${sum.sens_stories_indexed ?? 0} Filings</div>
                </div>
            </div>

            ${weightsPanelHtml}

            <!-- Strategy Presets & Saved Scans -->
            <div class="scanner-surface" style="display: flex; flex-direction: column; gap: 8px; padding: 12px 14px;">
                <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
                    <span style="font-size: 10px; font-weight: 800; text-transform: uppercase; color: var(--text-secondary); letter-spacing: 0.5px;">Institutional ETF Scanner Presets</span>
                    <button type="button" id="btn-scanner-save-screen" style="padding: 4px 10px; border-radius: 5px; background: rgba(212, 168, 75,0.14); border: 1px solid rgba(212, 168, 75,0.35); color: #d8b4fe; font-size: 10.5px; font-weight: 700; cursor: pointer;">+ Save Current Scan</button>
                </div>
                <div style="display: flex; gap: 7px; flex-wrap: wrap;">${presetsHtml}</div>
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding-top: 6px; border-top: 1px solid var(--border-color);">
                    <span style="font-size: 10px; font-weight: 700; color: var(--text-secondary); text-transform: uppercase;">Saved Scans:</span>
                    ${savedScansHtml}
                </div>
            </div>

            <!-- 12 Institutional ETF Criteria Filter Grid -->
            <div class="scanner-surface" style="padding: 14px; display: flex; flex-direction: column; gap: 10px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                    <span style="font-size: 11px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; display: inline-flex; align-items: center; gap: 6px;">
                        <i data-lucide="filter" style="width: 13px; height: 13px; color: var(--accent);"></i> Institutional ETF Opportunity &amp; Risk Filters (12 Criteria)
                    </span>
                    <div style="display: flex; gap: 8px;">
                        <button type="button" id="btn-scanner-clear-filters" style="padding: 5px 10px; border-radius: 6px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 11px; font-weight: 600; cursor: pointer;">Reset Filters</button>
                        <button type="button" id="btn-scanner-apply-filters" style="padding: 5px 12px; border-radius: 6px; background: rgba(212, 168, 75,0.16); border: 1px solid rgba(212, 168, 75,0.45); color: var(--accent); font-size: 11px; font-weight: 800; cursor: pointer;">Apply Filters</button>
                    </div>
                </div>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 9px; font-size: 11px;">
                    <div>
                        <label style="font-size: 9.5px; color: var(--text-secondary); font-weight: 600; display: block; margin-bottom: 3px;">1. Asset Class</label>
                        <select id="sc-f-asset" style="width: 100%; border-radius: 6px; padding: 5px 8px; font-size: 11px;">
                            <option value="all">All Asset Classes</option>
                            ${(scannerState.facets.asset_classes || []).map(c => `<option value="${escapeHtml(c)}" ${f.asset_class === c ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}
                        </select>
                    </div>
                    <div>
                        <label style="font-size: 9.5px; color: var(--text-secondary); font-weight: 600; display: block; margin-bottom: 3px;">2. Issuer</label>
                        <select id="sc-f-issuer" style="width: 100%; border-radius: 6px; padding: 5px 8px; font-size: 11px;">
                            <option value="all">All Issuers</option>
                            ${(scannerState.facets.issuers || []).map(i => `<option value="${escapeHtml(i)}" ${f.issuer === i ? "selected" : ""}>${escapeHtml(i)}</option>`).join("")}
                        </select>
                    </div>
                    <div>
                        <label style="font-size: 9.5px; color: var(--text-secondary); font-weight: 600; display: block; margin-bottom: 3px;">3. Classification</label>
                        <select id="sc-f-class" style="width: 100%; border-radius: 6px; padding: 5px 8px; font-size: 11px;">
                            ${CLASSIFICATIONS.map(c => `<option value="${c}" ${f.classification === c ? "selected" : ""}>${c === "all" ? "All 7 Tiers" : c}</option>`).join("")}
                        </select>
                    </div>
                    <div>
                        <label style="font-size: 9.5px; color: var(--text-secondary); font-weight: 600; display: block; margin-bottom: 3px;">4. Risk Tolerance</label>
                        <select id="sc-f-risk" style="width: 100%; border-radius: 6px; padding: 5px 8px; font-size: 11px;">
                            <option value="all" ${f.risk_tolerance === "all" ? "selected" : ""}>All Risk Levels</option>
                            <option value="Low" ${f.risk_tolerance === "Low" ? "selected" : ""}>Low Risk Only</option>
                            <option value="Moderate" ${f.risk_tolerance === "Moderate" ? "selected" : ""}>Up to Moderate</option>
                            <option value="Elevated" ${f.risk_tolerance === "Elevated" ? "selected" : ""}>Exclude High Risk</option>
                            <option value="High" ${f.risk_tolerance === "High" ? "selected" : ""}>High Risk Only</option>
                        </select>
                    </div>
                    <div>
                        <label style="font-size: 9.5px; color: var(--text-secondary); font-weight: 600; display: block; margin-bottom: 3px;">5. Regulation 28</label>
                        <select id="sc-f-reg28" style="width: 100%; border-radius: 6px; padding: 5px 8px; font-size: 11px;">
                            <option value="all" ${f.reg28 === "all" ? "selected" : ""}>All Reg 28</option>
                            <option value="domestic" ${f.reg28 === "domestic" ? "selected" : ""}>SA Domestic Core</option>
                            <option value="offshore" ${f.reg28 === "offshore" ? "selected" : ""}>Offshore (45% Cap)</option>
                        </select>
                    </div>
                    <div>
                        <label style="font-size: 9.5px; color: var(--text-secondary); font-weight: 600; display: block; margin-bottom: 3px;">6. Technical Signal</label>
                        <select id="sc-f-tech" style="width: 100%; border-radius: 6px; padding: 5px 8px; font-size: 11px;">
                            <option value="all" ${f.technical_signal === "all" ? "selected" : ""}>All Signals</option>
                            <option value="bullish_stack" ${f.technical_signal === "bullish_stack" ? "selected" : ""}>Above SMA50 &amp; SMA200</option>
                            <option value="golden_cross" ${f.technical_signal === "golden_cross" ? "selected" : ""}>Golden Cross (SMA50 &gt; 200)</option>
                            <option value="oversold" ${f.technical_signal === "oversold" ? "selected" : ""}>Oversold Bounce (RSI ≤ 38)</option>
                            <option value="near_52w_high" ${f.technical_signal === "near_52w_high" ? "selected" : ""}>Near 52-Week High</option>
                        </select>
                    </div>
                    <div>
                        <label style="font-size: 9.5px; color: var(--text-secondary); font-weight: 600; display: block; margin-bottom: 3px;">7. Min Opp. Score</label>
                        <input type="number" id="sc-f-minscore" placeholder="e.g. 60" value="${escapeHtml(f.min_score)}" style="width: 100%; box-sizing: border-box; border-radius: 6px; padding: 5px 8px; font-size: 11px;">
                    </div>
                    <div>
                        <label style="font-size: 9.5px; color: var(--text-secondary); font-weight: 600; display: block; margin-bottom: 3px;">8. Max Risk Score</label>
                        <input type="number" id="sc-f-maxrisk" placeholder="e.g. 55" value="${escapeHtml(f.max_risk_score)}" style="width: 100%; box-sizing: border-box; border-radius: 6px; padding: 5px 8px; font-size: 11px;">
                    </div>
                    <div>
                        <label style="font-size: 9.5px; color: var(--text-secondary); font-weight: 600; display: block; margin-bottom: 3px;">9. Max Net TER (%)</label>
                        <input type="number" step="0.05" id="sc-f-maxter" placeholder="e.g. 0.35" value="${escapeHtml(f.max_ter)}" style="width: 100%; box-sizing: border-box; border-radius: 6px; padding: 5px 8px; font-size: 11px;">
                    </div>
                    <div>
                        <label style="font-size: 9.5px; color: var(--text-secondary); font-weight: 600; display: block; margin-bottom: 3px;">10. Min Yield (%)</label>
                        <input type="number" step="0.5" id="sc-f-minyield" placeholder="e.g. 3.5" value="${escapeHtml(f.min_yield)}" style="width: 100%; box-sizing: border-box; border-radius: 6px; padding: 5px 8px; font-size: 11px;">
                    </div>
                    <div>
                        <label style="font-size: 9.5px; color: var(--text-secondary); font-weight: 600; display: block; margin-bottom: 3px;">11. Min ADTV (Rm)</label>
                        <input type="number" step="0.5" id="sc-f-minliq" placeholder="e.g. 2.0" value="${escapeHtml(f.min_liquidity_m)}" style="width: 100%; box-sizing: border-box; border-radius: 6px; padding: 5px 8px; font-size: 11px;">
                    </div>
                    <div>
                        <label style="font-size: 9.5px; color: var(--text-secondary); font-weight: 600; display: block; margin-bottom: 3px;">12. Search / Holding</label>
                        <input type="text" id="sc-f-search" placeholder="Ticker, fund or holding..." value="${escapeHtml(f.search)}" style="width: 100%; box-sizing: border-box; border-radius: 6px; padding: 5px 8px; font-size: 11px;">
                    </div>
                </div>
            </div>

            <!-- Workflow Handoffs Bar -->
            <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; padding: 10px 14px; border-radius: 8px; background: rgba(212, 168, 75,0.06); border: 1px solid rgba(212, 168, 75,0.22);">
                <div style="font-size: 11px; color: var(--text-secondary);">
                    <strong style="color: var(--text-primary);">Click any ETF row</strong> to open the full 10-Factor Opportunity &amp; Risk Breakdown drawer.
                </div>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    <button type="button" id="btn-scanner-compare-top5" style="padding: 6px 11px; border-radius: 6px; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 11px; font-weight: 700; cursor: pointer;">Compare Top 5</button>
                    <button type="button" id="btn-scanner-build-top5" style="padding: 6px 11px; border-radius: 6px; background: linear-gradient(135deg, #d4a84b, #b88b31); border: none; color: #03101a; font-size: 11px; font-weight: 800; cursor: pointer;">Build Portfolio (Top 5)</button>
                    <button type="button" id="btn-scanner-send-opt" style="padding: 6px 11px; border-radius: 6px; background: rgba(212, 168, 75,0.12); border: 1px solid rgba(212, 168, 75,0.35); color: var(--accent); font-size: 11px; font-weight: 700; cursor: pointer;">Send to Optimizer</button>
                    <button type="button" id="btn-scanner-export-csv" style="padding: 6px 11px; border-radius: 6px; background: rgba(46, 194, 130,0.12); border: 1px solid rgba(46, 194, 130,0.35); color: #2ec282; font-size: 11px; font-weight: 700; cursor: pointer;">Export CSV</button>
                </div>
            </div>

            ${scannerState.error ? `<div style="padding: 12px; border-radius: 8px; background: rgba(229, 86, 97,0.14); border: 1px solid rgba(229, 86, 97,0.4); color: #fca5a5; font-size: 12px;">Error: ${escapeHtml(scannerState.error)}</div>` : ""}

            <!-- Ranked Results Table -->
            <div class="scanner-surface" style="overflow-x: auto;">
                <table style="width: 100%; border-collapse: collapse; text-align: left; color: var(--text-primary);">
                    <thead>
                        <tr class="scanner-table-head" style="font-size: 10px; text-transform: uppercase; letter-spacing: 0.4px;">
                            <th class="scanner-th-sort" data-sort="ticker" style="padding: 10px; cursor: pointer;">Ticker</th>
                            <th style="padding: 10px;">ETF Fund &amp; Signals</th>
                            <th class="scanner-th-sort" data-sort="opportunity_score" style="padding: 10px; cursor: pointer;">Opp. Score ⇅</th>
                            <th style="padding: 10px;">Classification</th>
                            <th class="scanner-th-sort" data-sort="risk_score" style="padding: 10px; cursor: pointer;">Risk Score ⇅</th>
                            <th class="scanner-th-sort" data-sort="ter_pct" style="padding: 10px; cursor: pointer;">TER ⇅</th>
                            <th class="scanner-th-sort" data-sort="r1y_pct" style="padding: 10px; cursor: pointer;">1Y / Alpha ⇅</th>
                            <th style="padding: 10px;">Technicals</th>
                            <th class="scanner-th-sort" data-sort="yield_pct" style="padding: 10px; cursor: pointer;">Yield / ADTV ⇅</th>
                            <th style="padding: 10px; text-align: right;">Actions</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${scannerState.loading && sorted.length === 0
                            ? `<tr><td colspan="10" style="text-align: center; padding: 36px; color: var(--text-secondary);">Scanning JSE ETF universe across 10 opportunity &amp; 10 risk factors...</td></tr>`
                            : (rowsHtml || `<tr><td colspan="10" style="text-align: center; padding: 36px; color: var(--text-secondary);">No JSE ETFs matched the active scanner filters.</td></tr>`)}
                    </tbody>
                </table>
            </div>

            <div style="font-size: 10px; color: var(--text-secondary); text-align: right;">${escapeHtml(scannerState.disclaimer)}</div>
        </div>
    `;

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    attachScannerEvents(container, sorted);
    renderScannerModalPortal(selectedItem);
}

let scannerEscHandler = null;

function closeScannerModal() {
    scannerState.selectedTicker = null;
    const portal = document.getElementById("etf-scanner-modal-portal");
    if (portal) portal.remove();
    if (scannerEscHandler) {
        document.removeEventListener("keydown", scannerEscHandler);
        scannerEscHandler = null;
    }
}

function handleScannerTickerAction(action, tk) {
    if (!tk) return;
    if (action === "research") {
        closeScannerModal();
        if (window.openResearchDeskForTicker) window.openResearchDeskForTicker(tk);
        else if (window.switchTabTo) window.switchTabTo("research");
    } else if (action === "compare") {
        if (window.toggleEtfSelection) window.toggleEtfSelection(tk);
        else {
            const list = Array.isArray(window.selectedEtfs) ? window.selectedEtfs : [];
            if (!list.includes(tk)) list.push(tk);
            saveCompareList(list);
        }
        closeScannerModal();
        if (window.switchTabTo) window.switchTabTo("compare");
        else renderScannerDom();
    } else if (action === "analytics") {
        closeScannerModal();
        if (window.selectAnalyticsTicker) window.selectAnalyticsTicker(tk);
        if (window.switchTabTo) window.switchTabTo("analytics");
    } else if (action === "builder") {
        const cur = { ...(state.customAllocations || {}) };
        if (!cur[tk]) cur[tk] = 20;
        state.customAllocations = cur;
        saveCustomAllocations();
        closeScannerModal();
        if (window.switchTabTo) window.switchTabTo("portfolios");
    }
}

function renderScannerModalPortal(selectedItem) {
    const existing = document.getElementById("etf-scanner-modal-portal");
    if (!selectedItem) {
        if (existing) existing.remove();
        if (scannerEscHandler) {
            document.removeEventListener("keydown", scannerEscHandler);
            scannerEscHandler = null;
        }
        return;
    }

    let portal = existing;
    if (!portal) {
        portal = document.createElement("div");
        portal.id = "etf-scanner-modal-portal";
        document.body.appendChild(portal);
    }
    portal.innerHTML = renderExplanationModalHtml(selectedItem);
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    portal.querySelector("#btn-close-scanner-modal")?.addEventListener("click", closeScannerModal);
    portal.querySelector("#etf-scanner-modal-backdrop")?.addEventListener("click", (e) => {
        if (e.target.id === "etf-scanner-modal-backdrop") closeScannerModal();
    });
    portal.querySelectorAll(".btn-modal-scanner-action").forEach(btn => {
        btn.addEventListener("click", () => handleScannerTickerAction(btn.dataset.action, btn.dataset.ticker));
    });

    if (scannerEscHandler) document.removeEventListener("keydown", scannerEscHandler);
    scannerEscHandler = (e) => {
        if (e.key === "Escape") closeScannerModal();
    };
    document.addEventListener("keydown", scannerEscHandler);
}

function readFiltersFromInputs(container) {
    const g = (id) => container.querySelector(`#${id}`)?.value ?? "";
    scannerState.filters = {
        asset_class: g("sc-f-asset") || "all",
        issuer: g("sc-f-issuer") || "all",
        classification: g("sc-f-class") || "all",
        risk_tolerance: g("sc-f-risk") || "all",
        reg28: g("sc-f-reg28") || "all",
        technical_signal: g("sc-f-tech") || "all",
        min_score: g("sc-f-minscore"),
        max_risk_score: g("sc-f-maxrisk"),
        max_ter: g("sc-f-maxter"),
        min_yield: g("sc-f-minyield"),
        min_liquidity_m: g("sc-f-minliq"),
        search: g("sc-f-search")
    };
}

function attachScannerEvents(container, sorted) {
    container.querySelector("#btn-scanner-toggle-weights")?.addEventListener("click", () => {
        scannerState.showWeights = !scannerState.showWeights;
        renderScannerDom();
    });

    container.querySelector("#btn-scanner-rescan")?.addEventListener("click", () => {
        readFiltersFromInputs(container);
        fetchScannerOpportunities(true);
    });

    // Weight sliders
    container.querySelectorAll(".scanner-weight-slider").forEach(sl => {
        sl.addEventListener("input", (e) => {
            const k = e.target.dataset.wkey;
            const v = Number(e.target.value);
            scannerState.weights[k] = v;
            const lbl = container.querySelector(`.scanner-weight-val[data-wkey="${k}"]`);
            if (lbl) lbl.textContent = `${v}%`;
            const sumEl = container.querySelector("#scanner-weight-sum");
            if (sumEl) {
                const s = Object.values(scannerState.weights).reduce((a, b) => a + (Number(b) || 0), 0);
                sumEl.textContent = `${s}%`;
                sumEl.style.color = s === 100 ? "#2ec282" : "#fbbf24";
            }
        });
    });

    container.querySelector("#btn-scanner-apply-weights")?.addEventListener("click", async () => {
        await fetch("/api/etf-scanner/weights", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ weights: scannerState.weights })
        });
        scannerState.showWeights = false;
        await fetchScannerOpportunities(true);
        if (typeof window.syncCanonicalScores === "function") window.syncCanonicalScores(true);
    });

    container.querySelector("#btn-scanner-reset-weights")?.addEventListener("click", async () => {
        const res = await fetch("/api/etf-scanner/weights/reset", { method: "POST" });
        if (res.ok) {
            const d = await res.json();
            const pctMap = {};
            Object.entries(d.weights || {}).forEach(([k, v]) => { pctMap[k] = Math.round(Number(v) * 100); });
            scannerState.weights = pctMap;
        }
        await fetchScannerOpportunities(true);
        if (typeof window.syncCanonicalScores === "function") window.syncCanonicalScores(true);
    });

    // Presets
    container.querySelectorAll(".scanner-preset-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const pid = btn.dataset.preset;
            if (scannerState.activePresetId === pid) {
                scannerState.activePresetId = null;
                scannerState.filters = { ...DEFAULT_FILTERS };
            } else {
                const p = SCANNER_PRESETS.find(x => x.id === pid);
                scannerState.activePresetId = pid;
                scannerState.filters = { ...DEFAULT_FILTERS, ...(p?.filters || {}) };
            }
            fetchScannerOpportunities(false);
        });
    });

    // Save / load / delete custom scans
    container.querySelector("#btn-scanner-save-screen")?.addEventListener("click", () => {
        readFiltersFromInputs(container);
        const name = window.prompt("Name this custom ETF scan (e.g. 'Low-TER SA Winners'):");
        if (!name || !name.trim()) return;
        const list = loadSavedScans();
        list.unshift({ name: name.trim(), filters: { ...scannerState.filters }, savedAt: new Date().toISOString() });
        persistSavedScans(list);
        renderScannerDom();
    });

    container.querySelectorAll(".btn-load-saved-scan").forEach(btn => {
        btn.addEventListener("click", () => {
            const list = loadSavedScans();
            const item = list[Number(btn.dataset.idx)];
            if (!item) return;
            scannerState.activePresetId = null;
            scannerState.filters = { ...DEFAULT_FILTERS, ...(item.filters || {}) };
            fetchScannerOpportunities(false);
        });
    });

    container.querySelectorAll(".btn-del-saved-scan").forEach(btn => {
        btn.addEventListener("click", () => {
            const list = loadSavedScans();
            list.splice(Number(btn.dataset.idx), 1);
            persistSavedScans(list);
            renderScannerDom();
        });
    });

    // Apply & Reset filters
    container.querySelector("#btn-scanner-apply-filters")?.addEventListener("click", () => {
        scannerState.activePresetId = null;
        readFiltersFromInputs(container);
        fetchScannerOpportunities(false);
    });
    container.querySelector("#sc-f-search")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            scannerState.activePresetId = null;
            readFiltersFromInputs(container);
            fetchScannerOpportunities(false);
        }
    });
    container.querySelector("#btn-scanner-clear-filters")?.addEventListener("click", () => {
        scannerState.activePresetId = null;
        scannerState.filters = { ...DEFAULT_FILTERS };
        fetchScannerOpportunities(false);
    });

    // Sorting
    container.querySelectorAll(".scanner-th-sort").forEach(th => {
        th.addEventListener("click", () => {
            const col = th.dataset.sort;
            if (scannerState.sortBy === col) {
                scannerState.sortDir = scannerState.sortDir === "desc" ? "asc" : "desc";
            } else {
                scannerState.sortBy = col;
                scannerState.sortDir = (col === "ter_pct" || col === "risk_score" || col === "ticker") ? "asc" : "desc";
            }
            renderScannerDom();
        });
    });

    // Row inspect (opens portal on document.body without losing scroll position)
    container.querySelectorAll(".scanner-row, .btn-scanner-inspect").forEach(el => {
        el.addEventListener("click", () => {
            scannerState.selectedTicker = el.dataset.ticker;
            const item = scannerState.opportunities.find(o => o.ticker === scannerState.selectedTicker);
            renderScannerModalPortal(item);
        });
    });

    container.querySelectorAll(".btn-scanner-compare").forEach(btn => {
        btn.addEventListener("click", () => {
            if (window.toggleEtfSelection) window.toggleEtfSelection(btn.dataset.ticker);
            renderScannerDom();
        });
    });
    container.querySelectorAll(".btn-scanner-builder").forEach(btn => {
        btn.addEventListener("click", () => handleScannerTickerAction("builder", btn.dataset.ticker));
    });

    // Bulk handoffs
    container.querySelector("#btn-scanner-compare-top5")?.addEventListener("click", () => {
        const top5 = sorted.slice(0, 5).map(x => x.ticker);
        if (top5.length === 0) return;
        if (window.selectedEtfs) window.selectedEtfs.splice(0, window.selectedEtfs.length, ...top5);
        saveCompareList(top5);
        if (window.switchTabTo) window.switchTabTo("compare");
    });

    container.querySelector("#btn-scanner-build-top5")?.addEventListener("click", () => {
        const top5 = sorted.slice(0, 5).map(x => x.ticker);
        if (top5.length === 0) return;
        const w = Math.floor(100 / top5.length);
        const alloc = {};
        top5.forEach((tk, i) => { alloc[tk] = i === 0 ? 100 - w * (top5.length - 1) : w; });
        state.customAllocations = alloc;
        saveCustomAllocations();
        if (window.switchTabTo) window.switchTabTo("portfolios");
    });

    container.querySelector("#btn-scanner-send-opt")?.addEventListener("click", () => {
        const top6 = sorted.slice(0, 6).map(x => x.ticker);
        if (top6.length === 0) return;
        const w = Math.floor(100 / top6.length);
        const alloc = {};
        top6.forEach((tk, i) => { alloc[tk] = i === 0 ? 100 - w * (top6.length - 1) : w; });
        state.customAllocations = alloc;
        saveCustomAllocations();
        if (window.switchTabTo) window.switchTabTo("optimizer");
    });

    container.querySelector("#btn-scanner-export-csv")?.addEventListener("click", exportScannerCsv);
}

export function initEtfScannerModule() {
    renderEtfScannerView();
}

export function renderEtfScannerView() {
    if (!scannerState.hasLoadedOnce && !scannerState.loading) {
        fetchScannerOpportunities(false);
    } else {
        renderScannerDom();
    }
}

if (typeof window !== "undefined") {
    window.initEtfScannerModule = initEtfScannerModule;
    window.renderEtfScannerView = renderEtfScannerView;
}
