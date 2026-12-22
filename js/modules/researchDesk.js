/**
 * js/modules/researchDesk.js
 * ANALYSE -> Institutional ETF Research Desk & 20-Agent AI Investment Committee
 * Adapted from `jse ai agents` (InvestmentCommitteeView.tsx + ResearchDeskView.tsx + pro30_agents.py)
 * and tailored specifically for JSE-listed ETFs:
 *   - 20 Pro 3.0 Core ETF Agents with Selective Orchestration (Quick Scan 8/20 | Standard & Deep 20/20)
 *   - Dedicated AI Investment Committee View: 4 Governance KPIs, Stance Distribution Bar & Filter Pills,
 *     Non-Concealed Material Inter-Agent Disagreements, 4 Institutional Committee Pillars (incl. Market Regime #15
 *     & Stat-Arb Peer Spread #17), and Expandable 20-Agent 8-Dimension Structured Reasoning Ledger
 *   - Interactive Score Gauge + Price / SMA-50 / SMA-200 Chart.js panel
 *   - 6-Stage Workspace: AI Investment Committee (20), Executive Memo, Dialectic Bull vs Bear Debate,
 *     Allocation Playbook, Independent Risk VETO, and 20-Agent Society & Live Q&A
 *   - Persisted Research Run History + Print / Export PDF Research Memo
 */

import { state, saveCustomAllocations, saveCompareList } from "../core/state.js";
import { escapeHtml } from "../core/utils.js";
import { renderAiResearchAnalyst } from "./aiResearchAnalyst.js";

let rdChartInstance = null;

const VERDICT_STYLES = {
    "STRONG BUY": { bg: "rgba(46, 194, 130,0.22)", border: "rgba(46, 194, 130,0.6)", color: "#2ec282" },
    "BUY":        { bg: "rgba(46, 194, 130,0.14)", border: "rgba(46, 194, 130,0.42)", color: "#6ee7b7" },
    "ACCUMULATE": { bg: "rgba(212, 168, 75,0.15)",  border: "rgba(212, 168, 75,0.45)",  color: "#d4a84b" },
    "HOLD":       { bg: "rgba(56,189,248,0.14)", border: "rgba(56,189,248,0.38)", color: "#38bdf8" },
    "REDUCE":     { bg: "rgba(245,158,11,0.16)", border: "rgba(245,158,11,0.45)", color: "#fbbf24" },
    "AVOID":      { bg: "rgba(229, 86, 97,0.18)",  border: "rgba(229, 86, 97,0.48)",  color: "#e55661" }
};

const VOTE_STYLES = {
    "Strong Buy":          { color: "#2ec282", bg: "rgba(46, 194, 130,0.18)", border: "rgba(46, 194, 130,0.48)", bar: "#2ec282" },
    "Buy":                 { color: "#2ec282", bg: "rgba(46, 194, 130,0.14)", border: "rgba(46, 194, 130,0.40)", bar: "#2ec282" },
    "Hold":                { color: "#38bdf8", bg: "rgba(56,189,248,0.14)", border: "rgba(56,189,248,0.38)", bar: "#38bdf8" },
    "Watch / Reduce":      { color: "#fbbf24", bg: "rgba(245,158,11,0.16)", border: "rgba(245,158,11,0.45)", bar: "#fbbf24" },
    "Sell / Avoid":        { color: "#e55661", bg: "rgba(229, 86, 97,0.18)",  border: "rgba(229, 86, 97,0.48)",  bar: "#e55661" },
    "Skipped (Quick Scan)":{ color: "#94a3b8", bg: "rgba(148,163,184,0.10)", border: "rgba(148,163,184,0.28)", bar: "#475569" }
};

const VOTE_ORDER = ["Strong Buy", "Buy", "Hold", "Watch / Reduce", "Sell / Avoid"];

let rdState = {
    workspaceView: "analyst",          // analyst | committee
    selectedTicker: "STX40",
    researchMode: "standard",          // quick_scan | standard | deep
    useAi: true,
    activeStage: "committee",          // committee | memo | debate | trade | risk | specialists
    selectedAgentKey: "chief_investment_agent",
    stanceFilter: "All",               // All | Strong Buy | Buy | Hold | Watch / Reduce | Sell / Avoid | Skipped (Quick Scan)
    expandedAgentKey: null,
    loading: false,
    error: null,
    report: null,
    history: [],
    showHistory: false,
    rerunningAgentKey: null,
    followupLoading: false,
    followupAnswers: {}                // { [agentKey]: [{ question, answer, answered_at, provider }] }
};

function fmtSigned(v, dec = 1) {
    if (v === null || v === undefined || isNaN(v)) return "—";
    const n = Number(v);
    return `${n >= 0 ? "+" : ""}${n.toFixed(dec)}%`;
}

function fmtZar(v, dec = 2) {
    if (v === null || v === undefined || isNaN(v)) return "—";
    return `R${Number(v).toFixed(dec)}`;
}

function renderFormattedMemoHtml(content) {
    const lines = String(content || "").split(/\r?\n/);
    const inlineFmt = (txt) => escapeHtml(txt)
        .replace(/\*\*([^*]+)\*\*/g, '<strong style="color: var(--text-primary); font-weight: 700;">$1</strong>');

    return lines.map(raw => {
        const line = raw.trim();
        if (!line) return "";
        if (/^-{3,}$/.test(line)) return `<hr style="border: none; border-top: 1px solid var(--border-color); margin: 10px 0;">`;
        if (line.startsWith("### ")) {
            return `<h4 style="margin: 0 0 8px 0; font-size: 13.5px; font-weight: 800; color: var(--accent); text-transform: uppercase; letter-spacing: 0.4px; border-bottom: 1px solid var(--border-color); padding-bottom: 6px;">${inlineFmt(line.slice(4))}</h4>`;
        }
        if (line.startsWith("#### ")) {
            return `<h5 style="margin: 12px 0 6px 0; font-size: 12px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; border-left: 3px solid var(--accent); padding-left: 8px;">${inlineFmt(line.slice(5))}</h5>`;
        }
        if (line.includes(" | ") && line.includes(":")) {
            const segs = line.split(" | ").map(s => s.trim()).filter(Boolean);
            return `<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px; margin: 8px 0;">${segs.map(s => `<div style="padding: 6px 10px; border-radius: 6px; background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); font-size: 11px; color: var(--text-secondary);">${inlineFmt(s)}</div>`).join("")}</div>`;
        }
        if (line.startsWith("- ")) {
            return `<div style="display: flex; align-items: flex-start; gap: 8px; margin: 4px 0; font-size: 12px; color: var(--text-secondary); line-height: 1.55;"><span style="width: 6px; height: 6px; border-radius: 50%; background: var(--accent); margin-top: 7px; flex-shrink: 0;"></span><span>${inlineFmt(line.slice(2))}</span></div>`;
        }
        return `<p style="margin: 6px 0; font-size: 12px; color: var(--text-secondary); line-height: 1.6;">${inlineFmt(line)}</p>`;
    }).join("");
}

function renderScoreGaugeSvg(score, confidence) {
    const val = Math.max(0, Math.min(100, Number(score) || 0));
    const radius = 56;
    const circumference = 2 * Math.PI * radius;
    const dashOffset = circumference * (1 - val / 100);
    const strokeCol = val >= 72 ? "#2ec282" : (val >= 56 ? "#d4a84b" : (val >= 42 ? "#fbbf24" : "#e55661"));

    return `
        <div style="display: flex; flex-direction: column; align-items: center; gap: 6px;">
            <div style="position: relative; width: 138px; height: 138px;">
                <svg viewBox="0 0 140 140" style="width: 100%; height: 100%; transform: rotate(-90deg);">
                    <circle cx="70" cy="70" r="${radius}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="11" />
                    <circle cx="70" cy="70" r="${radius}" fill="none" stroke="${strokeCol}" stroke-width="11" stroke-linecap="round"
                        stroke-dasharray="${circumference.toFixed(1)}" stroke-dashoffset="${dashOffset.toFixed(1)}" />
                </svg>
                <div style="position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;">
                    <span style="font-size: 28px; font-weight: 900; color: ${strokeCol}; font-family: monospace; line-height: 1;">${val.toFixed(0)}</span>
                    <span style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.6px; margin-top: 3px;">/ 100 Score</span>
                </div>
            </div>
            <span style="font-size: 10px; font-weight: 700; color: var(--text-secondary); padding: 2px 8px; border-radius: 10px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color);">${escapeHtml(confidence || "High Conviction")}</span>
        </div>
    `;
}

function drawResearchPriceChart(report) {
    const canvas = document.getElementById("research-desk-price-chart");
    if (!canvas || typeof Chart === "undefined") return;
    if (rdChartInstance) {
        try { rdChartInstance.destroy(); } catch (_) {}
        rdChartInstance = null;
    }
    if (typeof Chart.getChart === "function") {
        const existing = Chart.getChart(canvas);
        if (existing) try { existing.destroy(); } catch (_) {}
    }

    const series = report?.technical_indicators?.series || [];
    if (series.length < 2) return;

    const labels = series.map(p => {
        const parts = String(p.date || "").split("-");
        if (parts.length < 3) return p.date;
        const m = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][Number(parts[1]) - 1] || parts[1];
        return `${Number(parts[2])} ${m} '${parts[0].slice(2)}`;
    });

    const ctx = canvas.getContext("2d");
    const grad = ctx.createLinearGradient(0, 0, 0, 210);
    grad.addColorStop(0, "rgba(212, 168, 75, 0.24)");
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");

    rdChartInstance = new Chart(ctx, {
        type: "line",
        data: {
            labels,
            datasets: [
                {
                    label: `${report.ticker} Close (ZAR)`,
                    data: series.map(p => p.close),
                    borderColor: "#d4a84b",
                    backgroundColor: grad,
                    borderWidth: 2,
                    fill: true,
                    pointRadius: 0,
                    pointHoverRadius: 4,
                    tension: 0.1
                },
                {
                    label: "SMA 50",
                    data: series.map(p => p.sma50),
                    borderColor: "#fbbf24",
                    borderWidth: 1.5,
                    borderDash: [4, 3],
                    fill: false,
                    pointRadius: 0,
                    tension: 0.1
                },
                {
                    label: "SMA 200",
                    data: series.map(p => p.sma200),
                    borderColor: "#e2bc69",
                    borderWidth: 1.5,
                    borderDash: [6, 4],
                    fill: false,
                    pointRadius: 0,
                    tension: 0.1
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: "index", intersect: false },
            plugins: {
                legend: {
                    display: true,
                    position: "top",
                    labels: { color: "#94a3b8", font: { size: 10 }, boxWidth: 14 }
                },
                tooltip: {
                    callbacks: {
                        label: (c) => ` ${c.dataset.label}: R${Number(c.parsed.y).toFixed(2)}`
                    }
                }
            },
            scales: {
                x: { grid: { color: "rgba(255,255,255,0.04)" }, ticks: { color: "#94a3b8", font: { size: 10 }, maxTicksLimit: 10 } },
                y: { grid: { color: "rgba(255,255,255,0.06)" }, ticks: { color: "#94a3b8", font: { size: 10 }, callback: v => `R${Number(v).toFixed(0)}` } }
            }
        }
    });
}

function openPrintableReport(report) {
    if (!report) return;
    const win = window.open("", "_blank", "width=980,height=800");
    if (!win) return;
    const ic = report.investment_committee;
    const agents = ic?.agent_votes || Object.values(report.specialist_agents || {});
    const specialistsHtml = agents.map(ag => `
        <div style="border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 12px; margin-bottom: 10px; page-break-inside: avoid;">
            <div style="display:flex; justify-content:space-between; font-weight:700; font-size:12.5px;">
                <span>#${ag.index ?? ""} ${escapeHtml(ag.name)} — ${escapeHtml(ag.role)}</span>
                <span>${ag.invoked === false ? "Skipped (Quick Scan)" : `${ag.score}/100 (${escapeHtml(ag.vote || ag.stance)}) · Conf ${ag.confidence ?? "—"}%`}</span>
            </div>
            <p style="font-size:11.5px; margin:6px 0;">${escapeHtml(ag.summary)}</p>
            <ul style="font-size:11px; margin:4px 0 0 18px;">${(ag.bullets || []).map(b => `<li>${escapeHtml(b)}</li>`).join("")}</ul>
            ${ag.methodology ? `<div style="font-size:10.5px; color:#475569; margin-top:6px;"><strong>Methodology:</strong> ${escapeHtml(ag.methodology)} | <strong>Sources:</strong> ${escapeHtml((ag.sources || []).join(", "))}</div>` : ""}
        </div>
    `).join("");

    const disagreementsHtml = (ic?.material_disagreements || []).length > 0
        ? `<h2>Non-Concealed Material Inter-Agent Disagreements</h2><ul>${ic.material_disagreements.map(d => `<li style="font-size:11.5px;margin-bottom:5px;"><strong>${escapeHtml(d.pair)}</strong> (Δ ${d.spread_pts} pts): ${escapeHtml(d.bullish_reason)} vs ${escapeHtml(d.cautious_reason)}</li>`).join("")}</ul>`
        : "";

    win.document.write(`<!doctype html><html><head><title>JSE ETF AI Investment Committee Memo — ${escapeHtml(report.ticker)}</title>
        <style>body{font-family:Segoe UI,Arial,sans-serif;color:#0f172a;padding:28px;max-width:880px;margin:0 auto;} h1,h2,h3{margin:0 0 8px 0;} .meta{font-size:12px;color:#475569;margin-bottom:16px;} .kpi{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:14px 0;} .card{border:1px solid #cbd5e1;border-radius:6px;padding:10px;} @media print{button{display:none;}}</style>
    </head><body>
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0f172a;padding-bottom:10px;margin-bottom:14px;">
            <div>
                <h1>JSE ETF AI Investment Committee Memo: ${escapeHtml(report.ticker)}</h1>
                <div class="meta">${escapeHtml(report.name)} · ${escapeHtml(report.issuer)} · ${escapeHtml(report.asset_class)} · Mode: ${escapeHtml(String(report.research_mode || "standard").toUpperCase())} · Generated ${escapeHtml(String(report.created_at || "").slice(0, 19).replace("T", " "))} UTC</div>
            </div>
            <button onclick="window.print()" style="padding:8px 14px;background:#0f172a;color:#fff;border:none;border-radius:6px;cursor:pointer;font-weight:700;">Print / Save PDF</button>
        </div>
        <div class="kpi">
            <div class="card"><div style="font-size:10px;color:#64748b;">COMMITTEE VERDICT</div><div style="font-size:17px;font-weight:800;">${escapeHtml(report.recommendation)}</div></div>
            <div class="card"><div style="font-size:10px;color:#64748b;">20-AGENT CONSENSUS</div><div style="font-size:17px;font-weight:800;">${ic ? `${ic.consensus_agreement_pct}% (${ic.consensus_score}/100)` : `${report.scores?.overall_score}/100`}</div></div>
            <div class="card"><div style="font-size:10px;color:#64748b;">VOTE TALLY</div><div style="font-size:14px;font-weight:800;">${ic ? `${ic.bullish_votes} Bull · ${ic.neutral_votes} Hold · ${ic.bearish_votes} Bear` : "—"}</div></div>
            <div class="card"><div style="font-size:10px;color:#64748b;">RISK GATEKEEPER</div><div style="font-size:13px;font-weight:800;">${escapeHtml(ic?.risk_assessment?.status || report.allocation_playbook?.veto_status || "APPROVED")} (${report.allocation_playbook?.max_weight_pct}% cap)</div></div>
        </div>
        <h2 style="margin-top:16px;">Executive Investment Committee Memo</h2>
        <div style="white-space:pre-line;font-size:12px;line-height:1.6;margin-bottom:16px;">${escapeHtml(report.executive_memo)}</div>
        ${disagreementsHtml}
        <h2 style="margin-top:16px;">20-Agent Structured Reasoning Ledger (${agents.length} Core Agents)</h2>
        ${specialistsHtml}
        <p style="font-size:10px;color:#64748b;margin-top:20px;border-top:1px solid #cbd5e1;padding-top:8px;">${escapeHtml(report.analytical_disclaimer)}</p>
    </body></html>`);
    win.document.close();
}

async function fetchHistory() {
    try {
        const res = await fetch("/api/research/history");
        if (res.ok) {
            const data = await res.json();
            rdState.history = Array.isArray(data.runs) ? data.runs : [];
        }
    } catch (_) {}
}

export async function runEtfResearch(ticker, mode = rdState.researchMode, forceRefresh = false) {
    const clean = String(ticker || rdState.selectedTicker || "STX40").trim().toUpperCase().replace(/\.JO$/i, "");
    rdState.selectedTicker = clean;
    rdState.researchMode = mode;
    rdState.loading = true;
    rdState.error = null;
    rdState.stanceFilter = "All";
    rdState.expandedAgentKey = null;
    renderResearchDeskDom();

    try {
        const headers = { "Content-Type": "application/json" };

        const res = await fetch("/api/research/run", {
            method: "POST",
            headers,
            body: JSON.stringify({
                ticker: clean,
                research_mode: mode,
                force_refresh: forceRefresh,
                use_ai: rdState.useAi
            })
        });
        if (!res.ok) {
            const errBody = await res.json().catch(() => ({}));
            throw new Error(errBody.error || `Research API HTTP ${res.status}`);
        }
        rdState.report = await res.json();
        if (!rdState.report.specialist_agents?.[rdState.selectedAgentKey]) {
            rdState.selectedAgentKey = Object.keys(rdState.report.specialist_agents || {})[0] || "chief_investment_agent";
        }
        rdState.followupAnswers = {};
        await fetchHistory();
    } catch (err) {
        rdState.error = err.message || "Failed to generate ETF research report";
    } finally {
        rdState.loading = false;
        renderResearchDeskDom();
    }
}

function renderInvestmentCommitteeStageHtml(report) {
    const ic = report?.investment_committee;
    if (!ic) {
        return `
            <div style="padding: 18px; border-radius: 10px; background: rgba(245,158,11,0.08); border: 1px solid rgba(245,158,11,0.35); color: #fcd34d; font-size: 12px;">
                This historical run was generated before the 20-Agent AI Investment Committee upgrade. Click <strong>↻ Force Re-Analyze</strong> above to convene all 20 Pro 3.0 Core ETF Agents.
            </div>
        `;
    }

    const orch = ic.orchestration_plan || report.orchestration_plan || { selected_count: 20, skipped_count: 0, total_agents: 20, mode: report.research_mode };
    const tally = ic.voting_tally || {};
    const totalVoted = Math.max(1, (ic.bullish_votes || 0) + (ic.neutral_votes || 0) + (ic.bearish_votes || 0));
    const risk = ic.risk_assessment || {};
    const regime = ic.market_regime_agent || {};
    const statArb = ic.stat_arb_agent || {};
    const bull = ic.bull_case || {};
    const bear = ic.bear_case || {};
    const quant = ic.quantitative_validation || {};
    const allVotes = Array.isArray(ic.agent_votes) ? ic.agent_votes : Object.values(report.specialist_agents || {});

    const verdictStyle = VERDICT_STYLES[ic.final_recommendation] || VERDICT_STYLES.HOLD;
    const riskStatusUpper = String(risk.status || "APPROVED").toUpperCase();
    const riskColor = riskStatusUpper.includes("VETO") ? "#e55661" : (riskStatusUpper.includes("CAP") ? "#fbbf24" : "#2ec282");
    const agreementColor = ic.consensus_agreement_pct >= 75 ? "#2ec282" : (ic.consensus_agreement_pct >= 55 ? "#d4a84b" : "#fbbf24");

    // Stance distribution bar segments
    const barSegments = VOTE_ORDER.map(vName => {
        const count = Number(tally[vName] || 0);
        if (!count) return "";
        const pct = (count / totalVoted) * 100;
        const st = VOTE_STYLES[vName];
        return `<div title="${escapeHtml(vName)}: ${count} agents (${pct.toFixed(0)}%)" style="width: ${pct.toFixed(2)}%; background: ${st.bar}; height: 100%; transition: width 0.3s ease;"></div>`;
    }).join("");

    // Clickable filter pills
    const filterOptions = [
        { key: "All", label: `All (${allVotes.length})` },
        ...VOTE_ORDER.map(v => ({ key: v, label: `${v} (${tally[v] || 0})` })),
        ...(orch.skipped_count > 0 ? [{ key: "Skipped (Quick Scan)", label: `Skipped (${orch.skipped_count})` }] : [])
    ];

    const filteredVotes = rdState.stanceFilter === "All"
        ? allVotes
        : allVotes.filter(v => v.vote === rdState.stanceFilter);

    const disagreements = Array.isArray(ic.material_disagreements) ? ic.material_disagreements : [];

    return `
        <div style="display: flex; flex-direction: column; gap: 16px;">
            <!-- 1. Top 4 Institutional Governance KPI Cards -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 10px;">
                <div style="padding: 13px 14px; border-radius: 10px; background: ${verdictStyle.bg}; border: 1px solid ${verdictStyle.border}; display: flex; flex-direction: column; gap: 4px;">
                    <div style="font-size: 9.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">Committee Verdict</div>
                    <div style="font-size: 18px; font-weight: 900; color: ${verdictStyle.color}; letter-spacing: 0.3px;">${escapeHtml(ic.final_recommendation)}</div>
                    <div style="font-size: 10.5px; color: var(--text-secondary);">
                        ${escapeHtml(ic.confidence_level || "High")} Confidence &bull;
                        <span style="color:#2ec282;font-weight:700;">${ic.bullish_votes} Bull</span> /
                        <span style="color:#38bdf8;font-weight:700;">${ic.neutral_votes} Hold</span> /
                        <span style="color:#fbbf24;font-weight:700;">${ic.bearish_votes} Bear</span>
                    </div>
                </div>

                <div style="padding: 13px 14px; border-radius: 10px; background: rgba(0,0,0,0.26); border: 1px solid var(--border-color); display: flex; flex-direction: column; gap: 4px;">
                    <div style="font-size: 9.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">20-Agent Consensus Agreement</div>
                    <div style="font-size: 19px; font-weight: 900; font-family: monospace; color: ${agreementColor};">${ic.consensus_agreement_pct ?? "—"}%</div>
                    <div style="font-size: 10.5px; font-family: monospace; color: var(--text-secondary);">
                        Mean <strong>${ic.consensus_score ?? "—"}/100</strong> &bull; Dispersion σ = <strong>${ic.dispersion_std ?? "—"} pts</strong>
                    </div>
                </div>

                <div style="padding: 13px 14px; border-radius: 10px; background: ${riskColor}14; border: 1px solid ${riskColor}44; display: flex; flex-direction: column; gap: 4px;">
                    <div style="font-size: 9.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">Risk Gatekeeper (#13 Authority)</div>
                    <div style="font-size: 13px; font-weight: 900; color: ${riskColor}; line-height: 1.25;">${escapeHtml(risk.status || "APPROVED")}</div>
                    <div style="font-size: 10.5px; font-family: monospace; color: var(--text-secondary);">
                        Spot ${fmtZar(ic.current_price_zar)} → Target <strong style="color:#2ec282;">${fmtZar(ic.target_price_zar)}</strong> (${fmtSigned(ic.upside_potential_pct)})
                    </div>
                </div>

                <div style="padding: 13px 14px; border-radius: 10px; background: rgba(212, 168, 75,0.10); border: 1px solid rgba(212, 168, 75,0.34); display: flex; flex-direction: column; gap: 4px;">
                    <div style="font-size: 9.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">Selective Orchestration</div>
                    <div style="font-size: 19px; font-weight: 900; font-family: monospace; color: #d8b4fe;">${orch.selected_count} / ${orch.total_agents || 20} <span style="font-size: 11px; font-weight: 700;">Active</span></div>
                    <div style="font-size: 10.5px; color: var(--text-secondary);">
                        Mode: <strong style="text-transform:uppercase;">${escapeHtml(String(orch.mode || report.research_mode).replace("_", " "))}</strong>${orch.skipped_count > 0 ? ` (${orch.skipped_count} skipped)` : " (Full Committee)"}
                    </div>
                </div>
            </div>

            <!-- 2. 20-Agent Stance Distribution Stacked Bar & Clickable Filter Pills -->
            <div style="padding: 14px; border-radius: 10px; background: rgba(0,0,0,0.24); border: 1px solid var(--border-color); display: flex; flex-direction: column; gap: 10px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                    <span style="font-size: 11px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.4px;">20-Agent Committee Voting Distribution (${orch.selected_count} Invoked)</span>
                    <span style="font-size: 10.5px; color: var(--text-muted);">Click any stance pill to filter the structured reasoning ledger below</span>
                </div>
                <div style="height: 11px; width: 100%; border-radius: 6px; overflow: hidden; display: flex; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.08);">
                    ${barSegments}
                </div>
                <div style="display: flex; gap: 6px; flex-wrap: wrap; align-items: center;">
                    ${filterOptions.map(opt => {
                        const isAct = rdState.stanceFilter === opt.key;
                        const st = VOTE_STYLES[opt.key] || { color: "#d4a84b", bg: "rgba(212, 168, 75,0.14)", border: "rgba(212, 168, 75,0.45)" };
                        return `
                            <button type="button" class="btn-rd-stance-filter" data-stance="${escapeHtml(opt.key)}"
                                style="padding: 4px 10px; border-radius: 999px; font-size: 10.5px; font-weight: 700; cursor: pointer; transition: all 0.15s;
                                    border: 1px solid ${isAct ? st.color : st.border};
                                    background: ${isAct ? st.color : st.bg};
                                    color: ${isAct ? "#050814" : st.color};">
                                ${escapeHtml(opt.label)}
                            </button>
                        `;
                    }).join("")}
                    ${rdState.stanceFilter !== "All" ? `<button type="button" class="btn-rd-stance-filter" data-stance="All" style="padding: 4px 9px; border-radius: 999px; font-size: 10px; font-weight: 700; cursor: pointer; background: transparent; border: 1px dashed var(--border-color); color: var(--text-muted);">✕ Clear Filter</button>` : ""}
                </div>
            </div>

            <!-- 3. Non-Concealed Material Inter-Agent Disagreements -->
            ${disagreements.length > 0 ? `
                <div style="padding: 14px; border-radius: 10px; background: rgba(245,158,11,0.07); border: 1px solid rgba(245,158,11,0.38); display: flex; flex-direction: column; gap: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px;">
                        <span style="font-size: 11.5px; font-weight: 800; color: #fbbf24; text-transform: uppercase; letter-spacing: 0.4px;">⚠ Non-Concealed Material Inter-Agent Disagreements (${disagreements.length} Pairs ≥ 18 pts)</span>
                        <span style="font-size: 10px; color: var(--text-muted);">Pro 3.0 Governance Rule: Divergent specialist convictions are surfaced verbatim</span>
                    </div>
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap: 10px;">
                        ${disagreements.map(d => `
                            <div style="padding: 11px 12px; border-radius: 8px; background: rgba(0,0,0,0.28); border: 1px solid rgba(245,158,11,0.25); display: flex; flex-direction: column; gap: 6px;">
                                <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                                    <span style="font-size: 11px; font-weight: 800; color: var(--text-primary); line-height: 1.35;">${escapeHtml(d.pair)}</span>
                                    <span style="flex-shrink: 0; font-size: 10px; font-weight: 900; font-family: monospace; padding: 2px 7px; border-radius: 4px; background: rgba(245,158,11,0.2); color: #fbbf24;">Δ ${d.spread_pts} pts</span>
                                </div>
                                <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.45;">
                                    <strong style="color: #2ec282;">▲ ${escapeHtml(d.bullish_agent)}:</strong> ${escapeHtml(d.bullish_reason)}
                                </div>
                                <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.45;">
                                    <strong style="color: #e55661;">▼ ${escapeHtml(d.cautious_agent)}:</strong> ${escapeHtml(d.cautious_reason)}
                                </div>
                            </div>
                        `).join("")}
                    </div>
                </div>
            ` : `
                <div style="padding: 11px 14px; border-radius: 9px; background: rgba(46, 194, 130,0.08); border: 1px solid rgba(46, 194, 130,0.3); font-size: 11.5px; color: #6ee7b7; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px;">
                    <span><strong>✓ High Inter-Agent Alignment:</strong> No material disagreements (≥ 18 pts) detected across the ${orch.selected_count} active agents.</span>
                    <span style="font-family: monospace; font-size: 10.5px;">σ = ${ic.dispersion_std} pts</span>
                </div>
            `}

            <!-- 4. Four Institutional Committee Pillars (2x2 Grid) -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr)); gap: 12px;">
                <!-- Pillar 1: Bull Case -->
                <div style="padding: 14px; border-radius: 10px; background: rgba(46, 194, 130,0.06); border: 1px solid rgba(46, 194, 130,0.3); display: flex; flex-direction: column; gap: 8px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                        <span style="font-size: 11.5px; font-weight: 800; color: #2ec282; text-transform: uppercase;">1. Bull Case Synthesis</span>
                        <span style="font-size: 10.5px; font-family: monospace; font-weight: 800; color: #2ec282;">Target ${fmtZar(bull.upside_target_zar)} (${fmtSigned(bull.upside_potential_pct)})</span>
                    </div>
                    <p style="margin: 0; font-size: 11.5px; color: var(--text-primary); line-height: 1.5;">${escapeHtml(bull.thesis || "")}</p>
                    <div style="display: flex; flex-direction: column; gap: 4px;">
                        ${(bull.drivers || []).map(d => `<div style="font-size: 11px; color: var(--text-secondary); line-height: 1.45;">• ${escapeHtml(d)}</div>`).join("")}
                    </div>
                </div>

                <!-- Pillar 2: Independent Bear Case (#20) -->
                <div style="padding: 14px; border-radius: 10px; background: rgba(229, 86, 97,0.06); border: 1px solid rgba(229, 86, 97,0.3); display: flex; flex-direction: column; gap: 8px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                        <span style="font-size: 11.5px; font-weight: 800; color: #e55661; text-transform: uppercase;">2. Independent Bear Case (#20)</span>
                        <span style="font-size: 10.5px; font-family: monospace; font-weight: 800; color: #e55661;">Review Floor ${fmtZar(bear.downside_target_zar)} (-${bear.downside_risk_pct ?? "—"}%)</span>
                    </div>
                    <p style="margin: 0; font-size: 11.5px; color: var(--text-primary); line-height: 1.5;">${escapeHtml(bear.counterthesis || "")}</p>
                    <div style="display: flex; flex-direction: column; gap: 4px;">
                        ${(bear.vulnerabilities || []).slice(0, 3).map(v => `<div style="font-size: 11px; color: var(--text-secondary); line-height: 1.45;">• ${escapeHtml(v)}</div>`).join("")}
                    </div>
                    ${(bear.invalidation_triggers || []).length > 0 ? `
                        <div style="margin-top: 2px; padding: 8px 10px; border-radius: 7px; background: rgba(229, 86, 97,0.1); border: 1px dashed rgba(229, 86, 97,0.35);">
                            <div style="font-size: 9.5px; font-weight: 800; color: #fca5a5; text-transform: uppercase; margin-bottom: 4px;">Thesis Invalidation Triggers</div>
                            ${bear.invalidation_triggers.map(t => `<div style="font-size: 10.5px; color: var(--text-secondary); line-height: 1.4;">✕ ${escapeHtml(t)}</div>`).join("")}
                        </div>
                    ` : ""}
                </div>

                <!-- Pillar 3: Quantitative, Market Regime (#15) & Stat-Arb Peer (#17) -->
                <div style="padding: 14px; border-radius: 10px; background: rgba(212, 168, 75,0.05); border: 1px solid rgba(212, 168, 75,0.28); display: flex; flex-direction: column; gap: 8px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                        <span style="font-size: 11.5px; font-weight: 800; color: var(--accent); text-transform: uppercase;">3. Quant, Regime (#15) &amp; Stat-Arb (#17)</span>
                        <span style="font-size: 10.5px; font-family: monospace; font-weight: 800; color: var(--accent);">Sharpe ${quant.sharpe_ratio ?? "—"} · β ${quant.beta_top40 ?? "—"}</span>
                    </div>
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
                        <div style="padding: 8px 10px; border-radius: 7px; background: rgba(0,0,0,0.26); border: 1px solid var(--border-color);">
                            <div style="font-size: 9.5px; font-weight: 800; color: #38bdf8; text-transform: uppercase;">Market Regime (#15)</div>
                            <div style="font-size: 11.5px; font-weight: 800; color: var(--text-primary); margin-top: 2px;">${escapeHtml(regime.volatility_regime || "—")}</div>
                            <div style="font-size: 10px; font-family: monospace; color: var(--text-muted); margin-top: 2px;">20D: ${regime.vol_20d_annualized_pct ?? "—"}% vs 60D: ${regime.vol_60d_annualized_pct ?? "—"}%</div>
                            <div style="font-size: 10px; color: var(--text-secondary); margin-top: 3px;">${escapeHtml(regime.regime_fit || "")}</div>
                        </div>
                        <div style="padding: 8px 10px; border-radius: 7px; background: rgba(0,0,0,0.26); border: 1px solid var(--border-color);">
                            <div style="font-size: 9.5px; font-weight: 800; color: #d8b4fe; text-transform: uppercase;">Stat-Arb Peer (#17)</div>
                            <div style="font-size: 11.5px; font-weight: 800; color: var(--text-primary); margin-top: 2px;">${statArb.peer_ticker ? `${escapeHtml(report.ticker)} / ${escapeHtml(statArb.peer_ticker)}` : "No Peer Pair"}</div>
                            <div style="font-size: 10px; font-family: monospace; color: var(--text-muted); margin-top: 2px;">z: ${statArb.spread_z_score ?? "—"}σ · r: ${statArb.return_correlation ?? "—"} · HL: ${statArb.ou_half_life_days ?? "—"}d</div>
                            <div style="font-size: 10px; color: var(--text-secondary); margin-top: 3px;">${escapeHtml(statArb.pair_signal || "")}</div>
                        </div>
                    </div>
                    <p style="margin: 0; font-size: 11px; color: var(--text-secondary); line-height: 1.45;">${escapeHtml(quant.synthesis || "")}</p>
                </div>

                <!-- Pillar 4: Independent Risk Management Gatekeeper (#13) -->
                <div style="padding: 14px; border-radius: 10px; background: ${riskColor}0d; border: 1px solid ${riskColor}44; display: flex; flex-direction: column; gap: 8px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                        <span style="font-size: 11.5px; font-weight: 800; color: ${riskColor}; text-transform: uppercase;">4. Risk Gatekeeper Mandate (#13)</span>
                        <span style="font-size: 10.5px; font-family: monospace; font-weight: 800; color: ${riskColor};">Risk ${risk.risk_score ?? "—"}/100 (${escapeHtml(risk.risk_tier || "—")})</span>
                    </div>
                    <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; font-family: monospace; text-align: center;">
                        <div style="padding: 6px; border-radius: 6px; background: rgba(0,0,0,0.25); border: 1px solid var(--border-color);">
                            <div style="font-size: 9px; color: var(--text-muted);">1M 95% VaR</div>
                            <div style="font-size: 12px; font-weight: 800; color: #e55661;">-${risk.var_95_1m_pct ?? "—"}%</div>
                        </div>
                        <div style="padding: 6px; border-radius: 6px; background: rgba(0,0,0,0.25); border: 1px solid var(--border-color);">
                            <div style="font-size: 9px; color: var(--text-muted);">ANN. VOL</div>
                            <div style="font-size: 12px; font-weight: 800; color: #fbbf24;">${risk.annualized_volatility_pct ?? "—"}%</div>
                        </div>
                        <div style="padding: 6px; border-radius: 6px; background: rgba(0,0,0,0.25); border: 1px solid var(--border-color);">
                            <div style="font-size: 9px; color: var(--text-muted);">WEIGHT CAP</div>
                            <div style="font-size: 12px; font-weight: 800; color: #d8b4fe;">${risk.max_weight_pct ?? 15}%</div>
                        </div>
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 4px;">
                        <div style="font-size: 9.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Mandatory Risk Conditions</div>
                        ${(risk.mandatory_conditions || []).map((c, idx) => `<div style="font-size: 11px; color: var(--text-secondary); line-height: 1.45;">${idx + 1}. ${escapeHtml(c)}</div>`).join("")}
                    </div>
                </div>
            </div>

            <!-- 5. Expandable 20-Agent Structured Reasoning Ledger (All 8 Mandatory Dimensions) -->
            <div style="display: flex; flex-direction: column; gap: 8px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                    <span style="font-size: 11.5px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.4px;">
                        20-Agent Structured Reasoning Ledger — Showing ${filteredVotes.length} of ${allVotes.length} Agents
                    </span>
                    <span style="font-size: 10.5px; color: var(--text-muted);">Click any agent row to inspect all 8 mandatory Pro 3.0 audit dimensions or ask a live question</span>
                </div>

                <div style="display: flex; flex-direction: column; gap: 6px;">
                    ${filteredVotes.length === 0 ? `
                        <div style="padding: 16px; text-align: center; border-radius: 8px; background: rgba(0,0,0,0.2); border: 1px solid var(--border-color); font-size: 11.5px; color: var(--text-muted);">
                            No agents cast the <strong>${escapeHtml(rdState.stanceFilter)}</strong> stance in this run.
                        </div>
                    ` : filteredVotes.map(ag => {
                        const isExpanded = rdState.expandedAgentKey === ag.key;
                        const vst = VOTE_STYLES[ag.vote] || VOTE_STYLES.Hold;
                        const dimmed = ag.invoked === false ? "opacity: 0.65;" : "";
                        return `
                            <div style="border-radius: 9px; border: 1px solid ${isExpanded ? "rgba(212, 168, 75,0.5)" : "var(--border-color)"}; background: ${isExpanded ? "rgba(212, 168, 75,0.06)" : "rgba(0,0,0,0.22)"}; overflow: hidden; ${dimmed}">
                                <button type="button" class="btn-rd-toggle-ledger-agent" data-agent="${escapeHtml(ag.key)}"
                                    style="width: 100%; text-align: left; padding: 10px 13px; background: transparent; border: none; cursor: pointer; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
                                    <div style="display: flex; align-items: center; gap: 10px; min-width: 220px; flex: 1;">
                                        <span style="font-family: monospace; font-size: 10.5px; font-weight: 800; color: var(--text-muted); width: 24px; text-align: right;">#${ag.index ?? ""}</span>
                                        <div style="min-width: 0;">
                                            <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                                                <span style="font-size: 12px; font-weight: 800; color: ${isExpanded ? "var(--accent)" : "var(--text-primary)"};">${escapeHtml(ag.name)}</span>
                                                <span style="font-size: 9px; padding: 1px 6px; border-radius: 4px; background: rgba(255,255,255,0.06); color: var(--text-muted);">${escapeHtml(ag.group || ag.tier || "Core")}</span>
                                            </div>
                                            <div style="font-size: 10.5px; color: var(--text-secondary); margin-top: 2px; line-height: 1.35;">${escapeHtml(ag.summary || "")}</div>
                                        </div>
                                    </div>
                                    <div style="display: flex; align-items: center; gap: 10px; flex-shrink: 0;">
                                        <span style="font-size: 10px; font-family: monospace; color: var(--text-muted);">Conf ${ag.confidence ?? "—"}%</span>
                                        <span style="font-size: 12px; font-weight: 900; font-family: monospace; color: ${vst.color}; min-width: 44px; text-align: right;">${ag.invoked === false ? "—" : `${ag.score}/100`}</span>
                                        <span style="font-size: 10px; font-weight: 800; padding: 3px 9px; border-radius: 999px; background: ${vst.bg}; border: 1px solid ${vst.border}; color: ${vst.color}; min-width: 96px; text-align: center;">${escapeHtml(ag.vote || ag.stance)}</span>
                                        <span style="font-size: 11px; color: var(--text-muted);">${isExpanded ? "▲" : "▼"}</span>
                                    </div>
                                </button>

                                ${isExpanded ? `
                                    <div style="padding: 12px 14px 14px 14px; border-top: 1px solid var(--border-color); background: rgba(0,0,0,0.28); display: flex; flex-direction: column; gap: 10px;">
                                        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                                            <span style="font-size: 10.5px; color: var(--text-muted);"><strong>Role:</strong> ${escapeHtml(ag.role)} &bull; <strong>Tier:</strong> ${escapeHtml(ag.tier)}</span>
                                            <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                                                <button type="button" class="btn-rd-jump-agent-qa" data-agent="${escapeHtml(ag.key)}"
                                                    style="padding: 4px 10px; border-radius: 6px; background: var(--accent); border: none; color: #000; font-size: 10.5px; font-weight: 800; cursor: pointer;">
                                                    💬 Ask ${escapeHtml(ag.name)} (Live Q&amp;A)
                                                </button>
                                            </div>
                                        </div>

                                        <!-- 8 Mandatory Structured Reasoning Dimensions -->
                                        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 8px; font-size: 11px;">
                                            <div style="padding: 8px 10px; border-radius: 7px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-color);">
                                                <div style="font-size: 9.5px; font-weight: 800; color: var(--accent); text-transform: uppercase; margin-bottom: 4px;">1. Data Used</div>
                                                <div style="color: var(--text-secondary); line-height: 1.45;">${escapeHtml((ag.data_used || []).join(" · ") || "Verified JSE ETF dataset")}</div>
                                            </div>
                                            <div style="padding: 8px 10px; border-radius: 7px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-color);">
                                                <div style="font-size: 9.5px; font-weight: 800; color: var(--accent); text-transform: uppercase; margin-bottom: 4px;">2. Analytical Methodology</div>
                                                <div style="color: var(--text-secondary); line-height: 1.45;">${escapeHtml(ag.methodology || "Deterministic institutional JSE ETF model")}</div>
                                            </div>
                                            <div style="padding: 8px 10px; border-radius: 7px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-color);">
                                                <div style="font-size: 9.5px; font-weight: 800; color: #38bdf8; text-transform: uppercase; margin-bottom: 4px;">3. Assumptions</div>
                                                ${(ag.assumptions || []).map(a => `<div style="color: var(--text-secondary); line-height: 1.4;">• ${escapeHtml(a)}</div>`).join("") || `<div style="color: var(--text-muted);">—</div>`}
                                            </div>
                                            <div style="padding: 8px 10px; border-radius: 7px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-color);">
                                                <div style="font-size: 9.5px; font-weight: 800; color: #2ec282; text-transform: uppercase; margin-bottom: 4px;">4. Key Findings</div>
                                                ${(ag.findings || ag.bullets || []).map(f => `<div style="color: var(--text-secondary); line-height: 1.4;">• ${escapeHtml(f)}</div>`).join("")}
                                            </div>
                                            <div style="padding: 8px 10px; border-radius: 7px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-color);">
                                                <div style="font-size: 9.5px; font-weight: 800; color: #d8b4fe; text-transform: uppercase; margin-bottom: 4px;">5. Confidence &amp; Score</div>
                                                <div style="color: var(--text-secondary); line-height: 1.45; font-family: monospace;">Score: <strong>${ag.score}/100</strong> &bull; Confidence: <strong>${ag.confidence}%</strong> &bull; Vote: <strong>${escapeHtml(ag.vote)}</strong></div>
                                            </div>
                                            <div style="padding: 8px 10px; border-radius: 7px; background: rgba(229, 86, 97,0.05); border: 1px solid rgba(229, 86, 97,0.22);">
                                                <div style="font-size: 9.5px; font-weight: 800; color: #e55661; text-transform: uppercase; margin-bottom: 4px;">6. Key Risks</div>
                                                ${(ag.risks || []).map(r => `<div style="color: var(--text-secondary); line-height: 1.4;">• ${escapeHtml(r)}</div>`).join("") || `<div style="color: var(--text-muted);">—</div>`}
                                            </div>
                                            <div style="padding: 8px 10px; border-radius: 7px; background: rgba(245,158,11,0.05); border: 1px solid rgba(245,158,11,0.22);">
                                                <div style="font-size: 9.5px; font-weight: 800; color: #fbbf24; text-transform: uppercase; margin-bottom: 4px;">7. Limitations</div>
                                                ${(ag.limitations || []).map(l => `<div style="color: var(--text-secondary); line-height: 1.4;">• ${escapeHtml(l)}</div>`).join("") || `<div style="color: var(--text-muted);">—</div>`}
                                            </div>
                                            <div style="padding: 8px 10px; border-radius: 7px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-color);">
                                                <div style="font-size: 9.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">8. Verified Sources</div>
                                                <div style="color: var(--text-secondary); line-height: 1.45;">${escapeHtml((ag.sources || []).join(" · ") || "JSE ETF Universe")}</div>
                                            </div>
                                        </div>
                                    </div>
                                ` : ""}
                            </div>
                        `;
                    }).join("")}
                </div>
            </div>
        </div>
    `;
}

function renderActiveStageHtml(report) {
    if (!report) return "";
    const stage = rdState.activeStage;

    if (stage === "committee") {
        return renderInvestmentCommitteeStageHtml(report);
    }

    if (stage === "memo") {
        return `
            <div style="display: flex; flex-direction: column; gap: 12px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <span style="font-size: 11px; font-weight: 800; color: var(--accent); text-transform: uppercase;">Executive Investment Committee Memo</span>
                        <span style="font-size: 10px; padding: 2px 7px; border-radius: 4px; background: rgba(212, 168, 75,0.14); border: 1px solid rgba(212, 168, 75,0.35); color: #d8b4fe;">
                            Engine: ${escapeHtml(report.ai_model_meta?.enhanced ? `Gemini (${report.ai_model_meta.model})` : "Deterministic 20-Agent Committee")}
                        </span>
                    </div>
                    <button type="button" id="btn-rd-copy-memo" style="padding: 5px 10px; border-radius: 6px; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-secondary); font-size: 11px; font-weight: 700; cursor: pointer;">Copy Memo</button>
                </div>
                <div style="padding: 16px; border-radius: 10px; background: rgba(0,0,0,0.22); border: 1px solid var(--border-color);">
                    ${renderFormattedMemoHtml(report.executive_memo)}
                </div>
            </div>
        `;
    }

    if (stage === "debate") {
        const dm = report.disagreement_metrics || {};
        const transcriptHtml = (report.debate_transcript || []).map(item => {
            const col = item.side === "bull" ? "#2ec282" : (item.side === "bear" ? "#e55661" : "#d4a84b");
            const bg = item.side === "bull" ? "rgba(46, 194, 130,0.07)" : (item.side === "bear" ? "rgba(229, 86, 97,0.07)" : "rgba(212, 168, 75,0.08)");
            return `
                <div style="padding: 12px 14px; border-radius: 8px; background: ${bg}; border: 1px solid ${col}44;">
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px; flex-wrap: wrap;">
                        <span style="font-size: 11px; font-weight: 800; color: ${col}; text-transform: uppercase;">Round ${item.round} · ${escapeHtml(item.speaker)}</span>
                        <span style="font-size: 11px; font-weight: 700; color: var(--text-primary);">${escapeHtml(item.headline)}</span>
                    </div>
                    <p style="margin: 0; font-size: 12px; color: var(--text-secondary); line-height: 1.55;">${escapeHtml(item.argument).replace(/\*\*([^*]+)\*\*/g, '<strong style="color:var(--text-primary);">$1</strong>')}</p>
                </div>
            `;
        }).join("");

        return `
            <div style="display: flex; flex-direction: column; gap: 14px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; padding: 10px 14px; border-radius: 8px; background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); font-size: 11.5px;">
                    <span><strong>Dialectic Committee Dispersion:</strong> <span style="color: var(--accent); font-weight: 800;">${escapeHtml(dm.consensus_label || "Balanced Debate")}</span></span>
                    <span style="font-family: monospace; color: var(--text-muted);">Bull Conviction: <strong style="color:#2ec282;">${dm.bull_conviction ?? "—"}/100</strong> &bull; Risk Score: <strong style="color:#fbbf24;">${dm.risk_score ?? "—"}/100</strong> &bull; σ: <strong>${dm.spread ?? "—"}</strong></span>
                </div>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: 12px;">
                    <div style="padding: 14px; border-radius: 10px; background: rgba(46, 194, 130,0.06); border: 1px solid rgba(46, 194, 130,0.3);">
                        <div style="font-size: 11.5px; font-weight: 800; color: #2ec282; text-transform: uppercase; margin-bottom: 8px;">▲ Bull ETF Strategist Case</div>
                        ${(report.bull_points || []).map(b => `<div style="font-size: 11.5px; color: var(--text-secondary); margin-bottom: 6px; line-height: 1.5;">• ${escapeHtml(b)}</div>`).join("")}
                    </div>
                    <div style="padding: 14px; border-radius: 10px; background: rgba(229, 86, 97,0.06); border: 1px solid rgba(229, 86, 97,0.3);">
                        <div style="font-size: 11.5px; font-weight: 800; color: #e55661; text-transform: uppercase; margin-bottom: 8px;">▼ Independent Bear Case Agent (#20)</div>
                        ${(report.bear_points || []).map(b => `<div style="font-size: 11.5px; color: var(--text-secondary); margin-bottom: 6px; line-height: 1.5;">• ${escapeHtml(b)}</div>`).join("")}
                    </div>
                </div>
                <div style="display: flex; flex-direction: column; gap: 8px;">
                    <div style="font-size: 11px; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">3-Round Dialectic Transcript</div>
                    ${transcriptHtml}
                </div>
            </div>
        `;
    }

    if (stage === "trade") {
        const pb = report.allocation_playbook || {};
        return `
            <div style="display: flex; flex-direction: column; gap: 14px;">
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px;">
                    <div style="padding: 12px; border-radius: 8px; background: rgba(212, 168, 75,0.08); border: 1px solid rgba(212, 168, 75,0.28);">
                        <div style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">Accumulation Entry Zone</div>
                        <div style="font-size: 15px; font-weight: 900; color: var(--accent); font-family: monospace; margin-top: 3px;">${escapeHtml(pb.entry_zone_zar || "—")}</div>
                    </div>
                    <div style="padding: 12px; border-radius: 8px; background: rgba(46, 194, 130,0.08); border: 1px solid rgba(46, 194, 130,0.28);">
                        <div style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">12M Base Target</div>
                        <div style="font-size: 15px; font-weight: 900; color: #2ec282; font-family: monospace; margin-top: 3px;">${escapeHtml(pb.target_12m_zar || "—")}</div>
                    </div>
                    <div style="padding: 12px; border-radius: 8px; background: rgba(245,158,11,0.08); border: 1px solid rgba(245,158,11,0.28);">
                        <div style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">Rebalance / Stop Review</div>
                        <div style="font-size: 15px; font-weight: 900; color: #fbbf24; font-family: monospace; margin-top: 3px;">${escapeHtml(pb.rebalance_review_zar || "—")}</div>
                    </div>
                    <div style="padding: 12px; border-radius: 8px; background: rgba(212, 168, 75,0.08); border: 1px solid rgba(212, 168, 75,0.28);">
                        <div style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">Max Portfolio Weight</div>
                        <div style="font-size: 15px; font-weight: 900; color: #d8b4fe; font-family: monospace; margin-top: 3px;">${pb.max_weight_pct ?? 15}% Cap</div>
                    </div>
                </div>
                <div style="padding: 14px; border-radius: 10px; background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); display: flex; flex-direction: column; gap: 8px; font-size: 12px; color: var(--text-secondary);">
                    <div><strong style="color: var(--text-primary);">Portfolio Role:</strong> ${escapeHtml(pb.role_fit || "—")}</div>
                    <div><strong style="color: var(--text-primary);">Staging Strategy:</strong> ${escapeHtml(pb.recommended_tranche || "—")}</div>
                    <div><strong style="color: var(--text-primary);">JSE Execution Guidance:</strong> ${escapeHtml(pb.execution_order_type || "—")}</div>
                    <div><strong style="color: var(--text-primary);">Regulatory &amp; Tax Fit:</strong> ${escapeHtml(pb.reg28_status || "—")} &bull; SARS TFSA Eligible (R46,000/yr allowance)</div>
                </div>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    <button type="button" id="btn-rd-add-builder" style="padding: 8px 14px; border-radius: 7px; background: linear-gradient(135deg, #d4a84b, #b88b31); border: none; color: #000; font-size: 11.5px; font-weight: 800; cursor: pointer;">+ Add ${escapeHtml(report.ticker)} to Portfolio Builder</button>
                    <button type="button" id="btn-rd-open-compare" style="padding: 8px 14px; border-radius: 7px; background: rgba(212, 168, 75,0.12); border: 1px solid rgba(212, 168, 75,0.35); color: var(--accent); font-size: 11.5px; font-weight: 700; cursor: pointer;">Compare Side-by-Side</button>
                    <button type="button" id="btn-rd-open-analytics" style="padding: 8px 14px; border-radius: 7px; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 11.5px; font-weight: 700; cursor: pointer;">Open ETF Analytics</button>
                </div>
            </div>
        `;
    }

    if (stage === "risk") {
        const pb = report.allocation_playbook || {};
        const vetoCol = String(pb.veto_status || "").includes("VETO") ? "#e55661" : (String(pb.veto_status || "").includes("CAP") ? "#fbbf24" : "#2ec282");
        const riskBars = (report.risk_breakdown || []).map(f => {
            const sc = f.score ?? 0;
            const col = sc < 35 ? "#2ec282" : (sc < 55 ? "#38bdf8" : (sc < 72 ? "#fbbf24" : "#e55661"));
            return `
                <div style="padding: 10px 12px; border-radius: 8px; background: rgba(0,0,0,0.22); border: 1px solid var(--border-color);">
                    <div style="display: flex; justify-content: space-between; font-size: 11px; margin-bottom: 4px;">
                        <span style="font-weight: 700; color: var(--text-primary);">${escapeHtml(f.label)}</span>
                        <span style="font-family: monospace; font-weight: 800; color: ${col};">${f.status === "available" ? `${f.score}/100` : "N/A"}</span>
                    </div>
                    <div style="height: 5px; background: rgba(255,255,255,0.08); border-radius: 4px; overflow: hidden; margin-bottom: 4px;">
                        <div style="width: ${f.status === "available" ? sc : 0}%; height: 100%; background: ${col};"></div>
                    </div>
                    <div style="font-size: 10px; color: var(--text-muted);">${escapeHtml(f.detail || "")}</div>
                </div>
            `;
        }).join("");

        return `
            <div style="display: flex; flex-direction: column; gap: 12px;">
                <div style="padding: 12px 14px; border-radius: 9px; background: ${vetoCol}18; border: 1px solid ${vetoCol}55; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                    <span style="font-size: 12px; font-weight: 800; color: ${vetoCol};">RISK MANAGER VETO (#13): ${escapeHtml(pb.veto_status || "APPROVED")}</span>
                    <span style="font-size: 11px; font-family: monospace; color: var(--text-primary);">Composite Risk: <strong>${report.scores?.risk_score}/100 (${escapeHtml(report.scores?.risk_level)})</strong> &bull; Max Cap: <strong>${pb.max_weight_pct}%</strong></span>
                </div>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px;">
                    ${riskBars}
                </div>
            </div>
        `;
    }

    // stage === "specialists" (20-Agent ETF Society + Interactive Follow-Up Q&A)
    const agentsList = Array.isArray(report.investment_committee?.agent_votes)
        ? report.investment_committee.agent_votes
        : Object.values(report.specialist_agents || {});
    const activeAgent = report.specialist_agents?.[rdState.selectedAgentKey] || agentsList[0];
    const qaList = rdState.followupAnswers[activeAgent?.key] || [];
    const activeVst = VOTE_STYLES[activeAgent?.vote || activeAgent?.stance] || VOTE_STYLES.Hold;

    return `
        <div style="display: grid; grid-template-columns: minmax(240px, 300px) minmax(0, 1fr); gap: 14px; align-items: start;">
            <!-- Left: Scrollable 20-Agent Roster -->
            <div style="display: flex; flex-direction: column; gap: 5px; max-height: 600px; overflow-y: auto; padding-right: 4px;">
                ${agentsList.map(ag => {
                    const isSel = activeAgent && ag.key === activeAgent.key;
                    const vst = VOTE_STYLES[ag.vote] || VOTE_STYLES.Hold;
                    return `
                        <button type="button" class="btn-rd-select-agent" data-agent="${escapeHtml(ag.key)}"
                            style="text-align: left; padding: 8px 10px; border-radius: 8px; border: 1px solid ${isSel ? 'rgba(212, 168, 75,0.55)' : 'var(--border-color)'}; background: ${isSel ? 'rgba(212, 168, 75,0.12)' : 'rgba(0,0,0,0.2)'}; cursor: pointer; display: flex; justify-content: space-between; align-items: center; gap: 8px; opacity: ${ag.invoked === false ? '0.6' : '1'};">
                            <div style="min-width: 0;">
                                <div style="font-size: 11px; font-weight: 800; color: ${isSel ? 'var(--accent)' : 'var(--text-primary)'}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                                    <span style="font-family: monospace; color: var(--text-muted); margin-right: 4px;">#${ag.index ?? ""}</span>${escapeHtml(ag.name)}
                                </div>
                                <div style="font-size: 9.5px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(ag.role)}</div>
                            </div>
                            <span style="font-size: 11px; font-weight: 900; font-family: monospace; color: ${vst.color}; flex-shrink: 0;">${ag.invoked === false ? "SKIP" : ag.score}</span>
                        </button>
                    `;
                }).join("")}
            </div>

            <!-- Right: Active Specialist Contract, 8-Dimension Audit & Interactive Q&A -->
            ${activeAgent ? `
                <div style="padding: 16px; border-radius: 10px; background: rgba(0,0,0,0.24); border: 1px solid var(--border-color); display: flex; flex-direction: column; gap: 12px; min-width: 0;">
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 8px; border-bottom: 1px solid var(--border-color); padding-bottom: 10px;">
                        <div>
                            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                                <span style="font-size: 14px; font-weight: 800; color: var(--accent);">#${activeAgent.index ?? ""} ${escapeHtml(activeAgent.name)}</span>
                                <span style="font-size: 9.5px; padding: 2px 7px; border-radius: 4px; background: rgba(255,255,255,0.06); color: var(--text-muted);">${escapeHtml(activeAgent.group || activeAgent.tier)} · ${escapeHtml(activeAgent.tier)} Tier</span>
                                <span style="font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 999px; background: ${activeVst.bg}; border: 1px solid ${activeVst.border}; color: ${activeVst.color};">${escapeHtml(activeAgent.vote || activeAgent.stance)} · ${activeAgent.score}/100</span>
                            </div>
                            <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">${escapeHtml(activeAgent.role)} &bull; Confidence: ${activeAgent.confidence ?? "—"}%</div>
                        </div>
                        <button type="button" id="btn-rd-rerun-agent" data-agent="${escapeHtml(activeAgent.key)}" ${rdState.rerunningAgentKey === activeAgent.key ? "disabled" : ""}
                            style="padding: 5px 10px; border-radius: 6px; background: rgba(212, 168, 75,0.12); border: 1px solid rgba(212, 168, 75,0.35); color: var(--accent); font-size: 10.5px; font-weight: 700; cursor: pointer;">
                            ${rdState.rerunningAgentKey === activeAgent.key ? "Re-running..." : "↻ Re-run Specialist"}
                        </button>
                    </div>

                    <p style="margin: 0; font-size: 12px; color: var(--text-primary); line-height: 1.6;">${escapeHtml(activeAgent.summary)}</p>

                    <div style="display: flex; flex-direction: column; gap: 5px;">
                        ${(activeAgent.bullets || []).map(b => `<div style="font-size: 11.5px; color: var(--text-secondary); line-height: 1.5;">• ${escapeHtml(b)}</div>`).join("")}
                    </div>

                    ${activeAgent.methodology ? `
                        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; font-size: 10.5px; padding-top: 6px; border-top: 1px dashed var(--border-color);">
                            <div style="color: var(--text-secondary);"><strong style="color: var(--accent);">Methodology:</strong> ${escapeHtml(activeAgent.methodology)}</div>
                            <div style="color: var(--text-secondary);"><strong style="color: #fbbf24;">Limitations:</strong> ${escapeHtml((activeAgent.limitations || []).join(" "))}</div>
                            <div style="color: var(--text-secondary);"><strong style="color: var(--text-muted);">Sources:</strong> ${escapeHtml((activeAgent.sources || []).join(" · "))}</div>
                        </div>
                    ` : ""}

                    <!-- Interactive Follow-Up Q&A -->
                    <div style="margin-top: 4px; padding-top: 12px; border-top: 1px solid var(--border-color); display: flex; flex-direction: column; gap: 8px;">
                        <div style="font-size: 10.5px; font-weight: 800; color: #38bdf8; text-transform: uppercase;">Ask ${escapeHtml(activeAgent.name)} a Follow-Up Question</div>
                        <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                            <button type="button" class="btn-rd-quick-q" data-q="How does this ETF fit inside a South African TFSA?" style="padding: 3px 8px; border-radius: 5px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-muted); font-size: 10px; cursor: pointer;">TFSA suitability?</button>
                            <button type="button" class="btn-rd-quick-q" data-q="What is the biggest downside catalyst to watch over the next 6 months?" style="padding: 3px 8px; border-radius: 5px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-muted); font-size: 10px; cursor: pointer;">Biggest 6M risk?</button>
                            <button type="button" class="btn-rd-quick-q" data-q="How does the TER, Sharpe, and peer spread compare to JSE peers?" style="padding: 3px 8px; border-radius: 5px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-muted); font-size: 10px; cursor: pointer;">TER &amp; peer spread?</button>
                        </div>
                        <div style="display: flex; gap: 8px;">
                            <input type="text" id="rd-followup-input" placeholder="Ask about TER drag, ZAR FX risk, peer stat-arb spread, market regime, holdings..." style="flex: 1; background: rgba(0,0,0,0.35); border: 1px solid var(--border-color); border-radius: 6px; color: var(--text-primary); padding: 7px 10px; font-size: 11.5px;">
                            <button type="button" id="btn-rd-ask-followup" ${rdState.followupLoading ? "disabled" : ""} style="padding: 7px 14px; border-radius: 6px; background: var(--accent); border: none; color: #000; font-size: 11.5px; font-weight: 800; cursor: pointer;">${rdState.followupLoading ? "Thinking..." : "Ask"}</button>
                        </div>
                        ${qaList.map(qa => `
                            <div style="padding: 10px 12px; border-radius: 7px; background: rgba(56,189,248,0.07); border: 1px solid rgba(56,189,248,0.22); font-size: 11.5px; line-height: 1.55;">
                                <div style="font-weight: 700; color: #38bdf8; margin-bottom: 4px;">Q: ${escapeHtml(qa.question)}</div>
                                <div style="color: var(--text-secondary);">${escapeHtml(qa.answer)}</div>
                            </div>
                        `).join("")}
                    </div>
                </div>
            ` : ""}
        </div>
    `;
}

function renderResearchDeskDom() {
    const container = document.getElementById("research-panel");
    if (!container) return;

    const allEtfs = Array.isArray(window.etfs) ? window.etfs : [];
    const sortedEtfs = [...allEtfs].sort((a, b) => String(a.ticker || "").localeCompare(String(b.ticker || "")));
    const report = rdState.report;
    const verdictStyle = VERDICT_STYLES[report?.recommendation] || VERDICT_STYLES.HOLD;
    const ic = report?.investment_committee;
    const activeAgentsCount = ic?.orchestration_plan?.selected_count || Object.keys(report?.specialist_agents || {}).length || 20;

    const historyDrawerHtml = rdState.showHistory ? `
        <div style="padding: 12px 14px; border-radius: 10px; background: rgba(0,0,0,0.24); border: 1px solid rgba(212, 168, 75,0.35); display: flex; flex-direction: column; gap: 8px;">
            <div style="font-size: 11px; font-weight: 800; color: #d8b4fe; text-transform: uppercase;">Persisted Research Desk &amp; Committee Run History (${rdState.history.length} saved)</div>
            <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                ${rdState.history.length > 0
                    ? rdState.history.slice(0, 12).map(h => `
                        <button type="button" class="btn-rd-load-history" data-runid="${h.run_id}" style="padding: 6px 10px; border-radius: 7px; background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 10.5px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;">
                            <strong style="color: var(--accent); font-family: monospace;">${escapeHtml(h.ticker)}</strong>
                            <span>${escapeHtml(h.recommendation)} (${h.overall_score})</span>
                            ${h.consensus_agreement_pct !== undefined ? `<span style="font-size: 9.5px; color: #2ec282; font-family: monospace;">${h.consensus_agreement_pct}%</span>` : ""}
                            <span style="font-size: 9.5px; color: var(--text-muted);">${escapeHtml(String(h.created_at || "").slice(5, 16).replace("T", " "))}</span>
                        </button>
                    `).join("")
                    : `<span style="font-size: 11px; color: var(--text-muted);">No historical research runs saved yet.</span>`}
            </div>
        </div>
    ` : "";

    const stageTabs = [
        { id: "committee", label: `AI Investment Committee (${activeAgentsCount}/20)`, icon: "users" },
        { id: "memo", label: "Executive Memo", icon: "file-text" },
        { id: "debate", label: "Bull vs Bear Debate", icon: "swords" },
        { id: "trade", label: "Allocation Playbook", icon: "target" },
        { id: "risk", label: "Risk & VETO", icon: "shield-alert" },
        { id: "specialists", label: "20-Agent Society & Q&A", icon: "brain" }
    ];

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 14px; width: 100%; box-sizing: border-box;">
            <!-- Workspace Mode Switcher: Conversational AI Research Analyst vs 20-Agent Investment Committee -->
            <div class="glass-box" style="padding: 10px 14px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                <div style="display: inline-flex; background: rgba(0,0,0,0.35); padding: 4px; border-radius: 8px; border: 1px solid var(--border-color); gap: 4px;">
                    <button type="button" class="btn-rd-workspace-view" data-view="analyst" style="padding: 7px 14px; border-radius: 6px; border: none; font-size: 12px; font-weight: 800; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; background: ${rdState.workspaceView === 'analyst' ? 'var(--accent)' : 'transparent'}; color: ${rdState.workspaceView === 'analyst' ? '#000' : 'var(--text-secondary)'};">
                        <i data-lucide="message-square-text" style="width: 14px; height: 14px;"></i> AI Investment Research Analyst (RAG)
                    </button>
                    <button type="button" class="btn-rd-workspace-view" data-view="committee" style="padding: 7px 14px; border-radius: 6px; border: none; font-size: 12px; font-weight: 800; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; background: ${rdState.workspaceView === 'committee' ? 'var(--accent)' : 'transparent'}; color: ${rdState.workspaceView === 'committee' ? '#000' : 'var(--text-secondary)'};">
                        <i data-lucide="users" style="width: 14px; height: 14px;"></i> 20-Agent ETF Investment Committee
                    </button>
                </div>
                <span style="font-size: 11px; color: var(--text-muted);">
                    ${rdState.workspaceView === 'analyst' ? 'Conversational JSE ETF & Portfolio RAG Analyst · Deterministic Quant + PDF Export' : 'Deep Single-ETF 20-Agent Committee Voting & Executive Memo'}
                </span>
            </div>

            ${rdState.workspaceView === 'analyst' ? `
                <div id="ai-research-analyst-container"></div>
            ` : `
            <!-- Header & ETF Selector Toolbar -->
            <div class="glass-box" style="padding: 16px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
                <div style="display: flex; flex-direction: column; gap: 4px; min-width: 240px; flex: 1;">
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <i data-lucide="brain" style="width: 18px; height: 18px; color: var(--accent);"></i>
                        <span style="font-size: 10px; font-weight: 800; color: var(--accent); text-transform: uppercase; letter-spacing: 0.6px;">20-Agent AI Investment Committee &amp; Institutional ETF Research Desk</span>
                    </div>
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <select id="rd-ticker-select" style="min-width: 260px; max-width: 100%; background: rgba(0,0,0,0.4); border: 1px solid rgba(212, 168, 75,0.35); border-radius: 7px; color: var(--text-primary); padding: 7px 10px; font-size: 12.5px; font-weight: 700; font-family: monospace;">
                            ${sortedEtfs.map(e => `<option value="${escapeHtml(e.ticker)}" ${rdState.selectedTicker === e.ticker ? "selected" : ""}>${escapeHtml(e.ticker)} — ${escapeHtml(e.name)} (${escapeHtml(e.assetClass || "ETF")})</option>`).join("")}
                        </select>
                        <span style="font-size: 11px; color: var(--text-muted); font-family: monospace;">(${escapeHtml(rdState.selectedTicker)}.JO)</span>
                    </div>
                </div>

                <!-- Mode, AI & Action Controls -->
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <div style="display: inline-flex; background: rgba(0,0,0,0.35); padding: 3px; border-radius: 7px; border: 1px solid var(--border-color);" title="Quick Scan invokes 8 core agents; Standard & Deep convene all 20 Pro 3.0 agents">
                        ${[
                            { id: "quick_scan", label: "Quick Scan (8)" },
                            { id: "standard", label: "Standard (20)" },
                            { id: "deep", label: "Deep (20)" }
                        ].map(m => `
                            <button type="button" class="btn-rd-mode" data-mode="${m.id}" style="padding: 5px 10px; border-radius: 5px; border: none; font-size: 10.5px; font-weight: 700; cursor: pointer; background: ${rdState.researchMode === m.id ? 'var(--accent)' : 'transparent'}; color: ${rdState.researchMode === m.id ? '#000' : 'var(--text-muted)'};">${m.label}</button>
                        `).join("")}
                    </div>
                    <button type="button" id="btn-rd-toggle-history" style="padding: 7px 11px; border-radius: 7px; background: rgba(212, 168, 75,0.12); border: 1px solid rgba(212, 168, 75,0.35); color: #d8b4fe; font-size: 11px; font-weight: 700; cursor: pointer;">History (${rdState.history.length})</button>
                    <button type="button" id="btn-rd-force-rerun" ${rdState.loading ? "disabled" : ""} style="padding: 7px 12px; border-radius: 7px; background: rgba(212, 168, 75,0.14); border: 1px solid rgba(212, 168, 75,0.4); color: var(--accent); font-size: 11px; font-weight: 800; cursor: pointer;">
                        ${rdState.loading ? "Synthesizing..." : "↻ Force Re-Analyze"}
                    </button>
                    <button type="button" id="btn-rd-export-pdf" ${!report ? "disabled" : ""} style="padding: 7px 12px; border-radius: 7px; background: rgba(46, 194, 130,0.18); border: 1px solid rgba(46, 194, 130,0.45); color: #2ec282; font-size: 11px; font-weight: 800; cursor: pointer;">Export PDF Memo</button>
                </div>
            </div>

            ${historyDrawerHtml}

            ${rdState.error ? `<div style="padding: 12px; border-radius: 8px; background: rgba(229, 86, 97,0.14); border: 1px solid rgba(229, 86, 97,0.4); color: #fca5a5; font-size: 12px;">Error: ${escapeHtml(rdState.error)}</div>` : ""}

            ${rdState.loading ? `
                <div class="glass-box" style="padding: 48px 20px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px;">
                    <div class="sankey-spinner"></div>
                    <div style="font-size: 14px; font-weight: 800; color: var(--text-primary);">Convening 20-Agent JSE ETF AI Investment Committee...</div>
                    <div style="font-size: 11px; color: var(--text-muted); max-width: 680px;">Running all 20 Pro 3.0 Core ETF Agents — Chief Investment Strategist, Cost &amp; Structure, Technical, Quant Factor, Momentum, Value, Growth, TFSA Dividend, SA Macro/FX, Holdings X-Ray, Live SENS, Liquidity, Risk Gatekeeper (#13), Portfolio Manager, Market Regime (#15), Execution Strategist, Stat-Arb Peer (#17), Performance, Data Audit &amp; Independent Bear (#20) for <strong>${escapeHtml(rdState.selectedTicker)}</strong></div>
                </div>
            ` : (report ? `
                <!-- Top Score Gauge + Interactive Price/SMA Chart -->
                <div style="display: grid; grid-template-columns: minmax(250px, 310px) minmax(0, 1fr); gap: 14px;">
                    <div class="glass-box" style="padding: 16px; display: flex; flex-direction: column; align-items: center; justify-content: space-between; gap: 12px;">
                        <div style="padding: 4px 12px; border-radius: 6px; font-size: 11.5px; font-weight: 900; letter-spacing: 0.5px; background: ${verdictStyle.bg}; border: 1px solid ${verdictStyle.border}; color: ${verdictStyle.color};">
                            ${escapeHtml(report.recommendation)} &bull; ${escapeHtml(report.classification)}
                        </div>
                        <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">Unified 10-Factor ETF Score</div>
                        ${renderScoreGaugeSvg(report.scores?.overall_score, ic ? `${ic.consensus_agreement_pct}% Committee Agreement` : report.scores?.confidence_level)}
                        <div style="width: 100%; display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; padding-top: 10px; border-top: 1px solid var(--border-color); text-align: center; font-family: monospace;">
                            <div title="Unweighted mean of the 20 specialist committee agent votes">
                                <div style="font-size: 9.5px; color: var(--text-muted);">AGENT VOTE AVG</div>
                                <div style="font-size: 13px; font-weight: 800; color: var(--accent);">${ic?.consensus_score ?? report.scores?.overall_score ?? "—"}</div>
                            </div>
                            <div>
                                <div style="font-size: 9.5px; color: var(--text-muted);">BULL / BEAR</div>
                                <div style="font-size: 13px; font-weight: 800; color: #2ec282;">${ic ? `${ic.bullish_votes}/${ic.bearish_votes}` : "—"}</div>
                            </div>
                            <div>
                                <div style="font-size: 9.5px; color: var(--text-muted);">RISK</div>
                                <div style="font-size: 13px; font-weight: 800; color: #fbbf24;">${report.scores?.risk_score ?? "—"}</div>
                            </div>
                        </div>
                    </div>

                    <div class="glass-box" style="padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; min-width: 0;">
                        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                            <span style="font-size: 11.5px; font-weight: 800; color: var(--text-primary); text-transform: uppercase;">${escapeHtml(report.ticker)} Daily Price &amp; Moving Averages (SMA-50 / SMA-200)</span>
                            <span style="font-size: 11px; font-family: monospace; color: var(--accent);">Spot: R${report.technical_indicators?.price_zar?.toFixed(2) ?? "—"} &bull; 1Y: ${fmtSigned(report.technical_indicators?.r1y_pct)}</span>
                        </div>
                        <div style="position: relative; height: 220px; width: 100%;">
                            <canvas id="research-desk-price-chart"></canvas>
                        </div>
                    </div>
                </div>

                <!-- 6-Stage Institutional Committee & Research Workspace -->
                <div class="glass-box" style="padding: 16px; display: flex; flex-direction: column; gap: 14px;">
                    <div style="display: flex; gap: 8px; flex-wrap: wrap; border-bottom: 1px solid var(--border-color); padding-bottom: 12px;">
                        ${stageTabs.map(t => {
                            const act = rdState.activeStage === t.id;
                            return `
                                <button type="button" class="btn-rd-stage" data-stage="${t.id}" style="padding: 7px 14px; border-radius: 7px; font-size: 11.5px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; border: 1px solid ${act ? 'rgba(212, 168, 75,0.45)' : 'var(--border-color)'}; background: ${act ? 'var(--accent)' : 'rgba(255,255,255,0.04)'}; color: ${act ? '#000' : 'var(--text-secondary)'};">
                                    <i data-lucide="${t.icon}" style="width: 13px; height: 13px;"></i> ${t.label}
                                </button>
                            `;
                        }).join("")}
                    </div>
                    ${renderActiveStageHtml(report)}
                </div>

                <!-- Deterministic Quantitative Metrics Strip -->
                <div class="glass-box" style="padding: 16px; display: flex; flex-direction: column; gap: 10px;">
                    <div style="font-size: 11px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 1px solid var(--border-color); padding-bottom: 6px;">Deterministic ETF Quantitative &amp; Technical Audit</div>
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(135px, 1fr)); gap: 8px; font-family: monospace;">
                        <div style="padding: 8px 10px; border-radius: 6px; background: rgba(0,0,0,0.22); border: 1px solid var(--border-color);"><div style="font-size: 9.5px; color: var(--text-muted);">RSI (14)</div><div style="font-size: 13px; font-weight: 800; color: var(--text-primary);">${report.technical_indicators?.rsi_14 ?? "—"}</div></div>
                        <div style="padding: 8px 10px; border-radius: 6px; background: rgba(0,0,0,0.22); border: 1px solid var(--border-color);"><div style="font-size: 9.5px; color: var(--text-muted);">TREND SIGNAL</div><div style="font-size: 12px; font-weight: 800; color: #2ec282;">${escapeHtml(report.technical_indicators?.trend_signal || "—")}</div></div>
                        <div style="padding: 8px 10px; border-radius: 6px; background: rgba(0,0,0,0.22); border: 1px solid var(--border-color);"><div style="font-size: 9.5px; color: var(--text-muted);">SMA 50 / 200</div><div style="font-size: 12px; font-weight: 800; color: var(--text-primary);">R${report.technical_indicators?.sma_50 ?? "—"} / R${report.technical_indicators?.sma_200 ?? "—"}</div></div>
                        <div style="padding: 8px 10px; border-radius: 6px; background: rgba(0,0,0,0.22); border: 1px solid var(--border-color);"><div style="font-size: 9.5px; color: var(--text-muted);">SUPPORT / RES</div><div style="font-size: 12px; font-weight: 800; color: var(--accent);">R${report.technical_indicators?.support_1 ?? "—"} / R${report.technical_indicators?.resistance_1 ?? "—"}</div></div>
                        <div style="padding: 8px 10px; border-radius: 6px; background: rgba(0,0,0,0.22); border: 1px solid var(--border-color);"><div style="font-size: 9.5px; color: var(--text-muted);">SHARPE / BETA</div><div style="font-size: 12px; font-weight: 800; color: var(--text-primary);">${report.technical_indicators?.sharpe_ratio ?? "—"} / ${report.technical_indicators?.beta_top40 ?? "—"}</div></div>
                        <div style="padding: 8px 10px; border-radius: 6px; background: rgba(0,0,0,0.22); border: 1px solid var(--border-color);"><div style="font-size: 9.5px; color: var(--text-muted);">NET TER / YIELD</div><div style="font-size: 12px; font-weight: 800; color: #d8b4fe;">${report.technical_indicators?.ter_pct ?? "—"}% / ${report.technical_indicators?.yield_pct ?? "0"}%</div></div>
                    </div>
                </div>
                <div style="font-size: 10px; color: var(--text-muted); text-align: right;">${escapeHtml(report.analytical_disclaimer || "")}</div>
            ` : "")}
            `}
        </div>
    `;

    container.querySelectorAll(".btn-rd-workspace-view").forEach(btn => {
        btn.addEventListener("click", () => {
            rdState.workspaceView = btn.dataset.view;
            if (rdState.workspaceView === "committee" && !rdState.report && !rdState.loading) {
                fetchHistory().then(() => runEtfResearch(rdState.selectedTicker, rdState.researchMode, false));
            } else {
                renderResearchDeskDom();
            }
        });
    });

    if (rdState.workspaceView === "analyst") {
        renderAiResearchAnalyst("ai-research-analyst-container");
        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
        return;
    }

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    if (report && !rdState.loading) drawResearchPriceChart(report);
    attachResearchDeskEvents(container);
}

function attachResearchDeskEvents(container) {
    container.querySelector("#rd-ticker-select")?.addEventListener("change", (e) => {
        runEtfResearch(e.target.value, rdState.researchMode, false);
    });

    container.querySelectorAll(".btn-rd-mode").forEach(btn => {
        btn.addEventListener("click", () => {
            runEtfResearch(rdState.selectedTicker, btn.dataset.mode, false);
        });
    });

    container.querySelector("#btn-rd-force-rerun")?.addEventListener("click", () => {
        runEtfResearch(rdState.selectedTicker, rdState.researchMode, true);
    });

    container.querySelector("#btn-rd-toggle-history")?.addEventListener("click", () => {
        rdState.showHistory = !rdState.showHistory;
        renderResearchDeskDom();
    });

    container.querySelectorAll(".btn-rd-load-history").forEach(btn => {
        btn.addEventListener("click", async () => {
            const res = await fetch(`/api/research/run/${btn.dataset.runid}`);
            if (res.ok) {
                rdState.report = await res.json();
                rdState.selectedTicker = rdState.report.ticker;
                rdState.researchMode = rdState.report.research_mode || "standard";
                rdState.stanceFilter = "All";
                rdState.expandedAgentKey = null;
                rdState.showHistory = false;
                if (!rdState.report.specialist_agents?.[rdState.selectedAgentKey]) {
                    rdState.selectedAgentKey = Object.keys(rdState.report.specialist_agents || {})[0] || "chief_investment_agent";
                }
                renderResearchDeskDom();
            }
        });
    });

    container.querySelector("#btn-rd-export-pdf")?.addEventListener("click", () => {
        openPrintableReport(rdState.report);
    });

    container.querySelectorAll(".btn-rd-stage").forEach(btn => {
        btn.addEventListener("click", () => {
            rdState.activeStage = btn.dataset.stage;
            renderResearchDeskDom();
        });
    });

    // AI Investment Committee: stance filter pills & expandable 20-agent ledger rows
    container.querySelectorAll(".btn-rd-stance-filter").forEach(btn => {
        btn.addEventListener("click", () => {
            rdState.stanceFilter = btn.dataset.stance || "All";
            rdState.expandedAgentKey = null;
            renderResearchDeskDom();
        });
    });

    container.querySelectorAll(".btn-rd-toggle-ledger-agent").forEach(btn => {
        btn.addEventListener("click", () => {
            const key = btn.dataset.agent;
            rdState.expandedAgentKey = rdState.expandedAgentKey === key ? null : key;
            renderResearchDeskDom();
        });
    });

    container.querySelectorAll(".btn-rd-jump-agent-qa").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const key = btn.dataset.agent;
            if (!key) return;
            rdState.selectedAgentKey = key;
            rdState.activeStage = "specialists";
            renderResearchDeskDom();
        });
    });

    container.querySelector("#btn-rd-copy-memo")?.addEventListener("click", () => {
        if (!rdState.report?.executive_memo) return;
        navigator.clipboard?.writeText(rdState.report.executive_memo).catch(() => {});
        const btn = container.querySelector("#btn-rd-copy-memo");
        if (btn) btn.textContent = "✓ Copied";
    });

    container.querySelector("#btn-rd-add-builder")?.addEventListener("click", () => {
        const tk = rdState.report?.ticker;
        if (!tk) return;
        const cur = { ...(state.customAllocations || {}) };
        if (!cur[tk]) cur[tk] = Math.min(20, rdState.report?.allocation_playbook?.max_weight_pct || 15);
        state.customAllocations = cur;
        saveCustomAllocations();
        if (window.switchTabTo) window.switchTabTo("portfolios");
    });

    container.querySelector("#btn-rd-open-compare")?.addEventListener("click", () => {
        const tk = rdState.report?.ticker;
        if (!tk) return;
        if (window.toggleEtfSelection) window.toggleEtfSelection(tk);
        else saveCompareList([tk]);
        if (window.switchTabTo) window.switchTabTo("compare");
    });

    container.querySelector("#btn-rd-open-analytics")?.addEventListener("click", () => {
        const tk = rdState.report?.ticker;
        if (!tk) return;
        if (window.selectAnalyticsTicker) window.selectAnalyticsTicker(tk);
        if (window.switchTabTo) window.switchTabTo("analytics");
    });

    // Specialist selection & rerun
    container.querySelectorAll(".btn-rd-select-agent").forEach(btn => {
        btn.addEventListener("click", () => {
            rdState.selectedAgentKey = btn.dataset.agent;
            renderResearchDeskDom();
        });
    });

    container.querySelector("#btn-rd-rerun-agent")?.addEventListener("click", async (e) => {
        const agentKey = e.target.dataset.agent;
        if (!rdState.report?.history_run_id || !agentKey) return;
        rdState.rerunningAgentKey = agentKey;
        renderResearchDeskDom();
        try {
            const res = await fetch("/api/research/rerun-agent", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ run_id: rdState.report.history_run_id, agent_key: agentKey })
            });
            if (res.ok) {
                const data = await res.json();
                if (data.report) rdState.report = data.report;
            }
        } finally {
            rdState.rerunningAgentKey = null;
            renderResearchDeskDom();
        }
    });

    const submitFollowup = async (qOverride) => {
        const input = container.querySelector("#rd-followup-input");
        const q = (qOverride ?? input?.value ?? "").trim();
        const agentKey = rdState.selectedAgentKey;
        if (!q || !rdState.report?.history_run_id || !agentKey) return;
        rdState.followupLoading = true;
        renderResearchDeskDom();
        try {
            const headers = { "Content-Type": "application/json" };
            const res = await fetch(`/api/research/${rdState.report.history_run_id}/agent/${encodeURIComponent(agentKey)}/followup`, {
                method: "POST",
                headers,
                body: JSON.stringify({ question: q })
            });
            if (res.ok) {
                const ans = await res.json();
                rdState.followupAnswers[agentKey] = [ans, ...(rdState.followupAnswers[agentKey] || [])];
            }
        } finally {
            rdState.followupLoading = false;
            renderResearchDeskDom();
        }
    };

    container.querySelector("#btn-rd-ask-followup")?.addEventListener("click", () => submitFollowup());
    container.querySelector("#rd-followup-input")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") submitFollowup();
    });
    container.querySelectorAll(".btn-rd-quick-q").forEach(btn => {
        btn.addEventListener("click", () => submitFollowup(btn.dataset.q));
    });
}

export function initResearchDeskModule() {
    if (typeof window !== "undefined" && window.location?.search) {
        const params = new URLSearchParams(window.location.search);
        const mode = params.get("mode");
        if (mode === "committee") rdState.workspaceView = "committee";
        else if (mode === "analyst") rdState.workspaceView = "analyst";
        const stg = params.get("stage");
        if (stg && ["committee", "memo", "debate", "trade", "risk", "specialists"].includes(stg)) {
            rdState.activeStage = stg;
            rdState.workspaceView = "committee";
        }
        const tk = params.get("ticker");
        if (tk) {
            rdState.selectedTicker = String(tk).trim().toUpperCase().replace(/\.JO$/i, "");
        }
    }
    renderResearchDeskView();
}

export function renderResearchDeskView(tickerOverride) {
    if (tickerOverride) {
        const clean = String(tickerOverride).trim().toUpperCase().replace(/\.JO$/i, "");
        rdState.workspaceView = "committee";
        if (clean && clean !== rdState.selectedTicker) {
            runEtfResearch(clean, rdState.researchMode, false);
            return;
        }
    }
    if (rdState.workspaceView === "analyst") {
        renderResearchDeskDom();
        return;
    }
    if (!rdState.report && !rdState.loading) {
        fetchHistory().then(() => runEtfResearch(rdState.selectedTicker, rdState.researchMode, false));
    } else {
        renderResearchDeskDom();
    }
}

export function openResearchDeskForTicker(ticker) {
    const clean = String(ticker || "STX40").trim().toUpperCase().replace(/\.JO$/i, "");
    rdState.selectedTicker = clean;
    rdState.workspaceView = "committee";
    rdState.activeStage = "committee";
    if (typeof window !== "undefined" && typeof window.switchTabTo === "function") {
        window.switchTabTo("research");
    }
    runEtfResearch(clean, rdState.researchMode, false);
}

if (typeof window !== "undefined") {
    window.initResearchDeskModule = initResearchDeskModule;
    window.renderResearchDeskView = renderResearchDeskView;
    window.openResearchDeskForTicker = openResearchDeskForTicker;
}
