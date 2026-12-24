/**
 * js/modules/aiResearchAnalyst.js
 * JSE ETF Analyzer — Conversational AI Investment Research Analyst (RAG Client)
 *
 * Features:
 * - Secure server-side RAG queries (/api/ai/analyst/query & /api/ai/analyst/report)
 *   — ZERO provider API keys in frontend code or browser localStorage!
 * - Grounded answers separating Verified Platform Data vs AI Interpretation
 * - Clickable ETF profile links & conversational multi-ETF Compare Tool launch
 * - Transparent Calculation Methodology + Data Source & Freshness metadata
 * - Account-persisted Research Conversations (GET/POST/DELETE /api/ai/analyst/conversations)
 * - Rate-limit & daily usage quota badge (/api/ai/analyst/usage)
 * - Institutional PDF Research Report export (single answer or full conversation)
 */

import { state, saveCompareList, subscribe } from "../core/state.js";
import { getSupabaseClient } from "../core/db.js";
import { collectDiagnosablePortfolios } from "./portfolioDoctorEngine.js";

export const ANALYST_SAMPLE_QUESTIONS = [
    { label: "Best 5Y Risk-Adjusted ETFs", query: "Which JSE ETFs have delivered the best risk-adjusted returns over five years?" },
    { label: "Compare Top 40 vs Capped All Share", query: "Compare the Satrix Top 40 and Capped All Share ETFs." },
    { label: "Best Global Diversification", query: "Which ETFs provide the best global diversification?" },
    { label: "My Naspers Exposure", query: "How much Naspers exposure do I have across my portfolio?" },
    { label: "Lowest TER ETFs", query: "Which ETFs have the lowest TER?" },
    { label: "Rand Weakens 10% Shock", query: "How would my portfolio perform if the rand weakened by 10%?" },
    { label: "Gold Exposure ETFs", query: "Which ETFs provide exposure to gold?" },
    { label: "Portfolio ETF Correlations", query: "What is the historical correlation between my ETFs?" },
    { label: "My Portfolio Weaknesses", query: "What are the weaknesses in my current portfolio?" }
];

const analystState = {
    conversations: [],
    activeConversationId: null,
    messages: [],
    loading: false,
    error: null,
    usage: null,
    selectedPortfolioId: null,
    containerId: "ai-research-analyst-container",
    loadedUserId: null
};

function esc(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function formatRichText(text) {
    return esc(text)
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/\n/g, "<br>");
}

async function getAuthContext() {
    let token = null;
    let userId = null;
    let isSignedIn = false;

    try {
        const sb = typeof getSupabaseClient === "function" ? getSupabaseClient() : null;
        if (sb && sb.auth && typeof sb.auth.getSession === "function") {
            const { data } = await sb.auth.getSession();
            if (data?.session?.access_token && data?.session?.user?.id) {
                token = data.session.access_token;
                userId = data.session.user.id;
                isSignedIn = true;
            }
        }
    } catch (_) {}

    if (!userId) {
        const cur = (typeof window !== "undefined" && window.currentUser) || (state && state.currentUser);
        if (cur && cur.id) {
            userId = cur.id;
            isSignedIn = !String(cur.id).startsWith("local_guest");
        } else {
            // Stable anonymous local session handle (never an API key)
            try {
                let handle = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("jse_analyst_session_id") : null;
                if (!handle) {
                    handle = `local_guest_${Date.now().toString(36)}`;
                    if (typeof sessionStorage !== "undefined") sessionStorage.setItem("jse_analyst_session_id", handle);
                }
                userId = handle;
            } catch (_) {
                userId = "local_guest_session";
            }
        }
    }

    const headers = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = `Bearer ${token}`;
    return { headers, userId, isSignedIn };
}

function getSelectedPortfolioContext() {
    const portfolios = collectDiagnosablePortfolios();
    const activeGlobal = state && state.activeUserPortfolio;
    if (activeGlobal && activeGlobal.allocations && Object.keys(activeGlobal.allocations).filter(t => Number(activeGlobal.allocations[t]) > 0).length > 0) {
        const isTfsa = String(activeGlobal.account_type || activeGlobal.wrapper || "").toLowerCase().includes("tfsa");
        return {
            portfolios,
            chosen: {
                id: activeGlobal.portfolio_id || activeGlobal.id || "active_global",
                name: activeGlobal.portfolio_name || activeGlobal.name || "Active Portfolio",
                source: isTfsa ? "tfsa" : "builder",
                allocations: { ...activeGlobal.allocations },
                capitalZar: Number(activeGlobal.initialCapital || activeGlobal.capital || 250000)
            }
        };
    }
    const chosen = portfolios.find(p => p.source === "builder") || portfolios.find(p => p.source === "tracker") || portfolios[0];
    return {
        portfolios,
        chosen: chosen || {
            id: "default",
            name: "Active Portfolio",
            source: "builder",
            allocations: { STX40: 30, STXWDM: 35, SYG500: 15, STXDIV: 10, GLD: 10 },
            capitalZar: 250000
        }
    };
}

// ─── SERVER API CLIENT ───────────────────────────────────────────────────────

export async function loadAnalystConversationsAndUsage() {
    try {
        const { headers, userId } = await getAuthContext();
        const [convRes, usageRes] = await Promise.all([
            fetch(`/api/ai/analyst/conversations?user_id=${encodeURIComponent(userId)}`, { headers }),
            fetch(`/api/ai/analyst/usage?user_id=${encodeURIComponent(userId)}`, { headers })
        ]);
        if (convRes.ok) {
            const data = await convRes.json();
            if (Array.isArray(data.conversations)) {
                analystState.conversations = data.conversations;
                if (!analystState.activeConversationId && analystState.messages.length === 0 && data.conversations.length > 0) {
                    analystState.activeConversationId = data.conversations[0].id;
                    analystState.messages = data.conversations[0].messages || [];
                }
            }
        }
        if (usageRes.ok) {
            const uData = await usageRes.json();
            if (uData && uData.usage) analystState.usage = uData.usage;
        }
        analystState.loadedUserId = userId;
    } catch (err) {
        console.warn("[ai-analyst] Could not sync conversations/usage:", err.message);
    }
}

export async function submitAnalystQuery(query, options = {}) {
    const clean = String(query || "").trim();
    if (!clean && !options.isReport) return null;

    analystState.loading = true;
    analystState.error = null;
    renderAiResearchAnalyst(analystState.containerId);

    try {
        const { headers, userId } = await getAuthContext();
        const { chosen } = getSelectedPortfolioContext();
        const endpoint = options.isReport ? "/api/ai/analyst/report" : "/api/ai/analyst/query";

        const resp = await fetch(endpoint, {
            method: "POST",
            headers,
            body: JSON.stringify({
                query: clean || "Generate a comprehensive portfolio analysis report",
                user_id: userId,
                conversationId: analystState.activeConversationId,
                portfolioAllocations: chosen.allocations,
                capitalZar: chosen.capitalZar,
                portfolioContext: { id: chosen.id, name: chosen.name, source: chosen.source, capitalZar: chosen.capitalZar },
                saveToAccount: true
            })
        });

        const data = await resp.json();
        if (!resp.ok) {
            if (data.usage) analystState.usage = data.usage;
            throw new Error(data.error || `Research Analyst request failed (${resp.status})`);
        }

        if (data.usage) analystState.usage = data.usage;
        if (data.answer) {
            analystState.messages = [...analystState.messages, data.answer];
        }
        if (data.conversation && data.conversation.id) {
            analystState.activeConversationId = data.conversation.id;
            await loadAnalystConversationsAndUsage();
        }
        return data.answer;
    } catch (err) {
        analystState.error = err.message;
        return null;
    } finally {
        analystState.loading = false;
        renderAiResearchAnalyst(analystState.containerId);
    }
}

export async function deleteSavedAnalystConversation(convId) {
    try {
        const { headers, userId } = await getAuthContext();
        await fetch("/api/ai/analyst/conversations/delete", {
            method: "POST",
            headers,
            body: JSON.stringify({ user_id: userId, id: convId })
        });
        analystState.conversations = analystState.conversations.filter(c => c.id !== convId);
        if (analystState.activeConversationId === convId) {
            analystState.activeConversationId = analystState.conversations[0]?.id || null;
            analystState.messages = analystState.conversations[0]?.messages || [];
        }
        renderAiResearchAnalyst(analystState.containerId);
    } catch (err) {
        analystState.error = `Could not delete conversation: ${err.message}`;
        renderAiResearchAnalyst(analystState.containerId);
    }
}

// ─── PDF RESEARCH REPORT EXPORT ──────────────────────────────────────────────

export function exportAnalystResearchToPdf(messagesToExport, title = "JSE ETF AI Investment Research Report") {
    const list = Array.isArray(messagesToExport) ? messagesToExport : (messagesToExport ? [messagesToExport] : analystState.messages);
    if (!list || list.length === 0) return false;

    const { chosen } = getSelectedPortfolioContext();
    const generatedAt = new Date().toLocaleString("en-ZA");

    const sectionsHtml = list.map((msg, idx) => {
        const table = msg.factualData?.summaryTable;
        const metrics = msg.factualData?.keyMetrics || [];
        const interp = msg.aiInterpretation || {};
        const meth = msg.methodology || {};
        const prov = msg.provenance || {};

        return `
            <div class="pdf-block">
                <div class="pdf-q">Query #${idx + 1}: ${esc(msg.query)}</div>
                <h2>${esc(msg.title)}</h2>

                <div class="pdf-section-label">1. Verified Platform Data (Deterministic Calculations)</div>
                <div class="pdf-metrics">
                    ${metrics.map(m => `<div class="pdf-metric"><span>${esc(m.label)}</span><strong>${esc(m.value)}</strong></div>`).join("")}
                </div>
                ${table && table.columns && table.rows ? `
                    <table>
                        <thead><tr>${table.columns.map(c => `<th>${esc(c)}</th>`).join("")}</tr></thead>
                        <tbody>${table.rows.map(r => `<tr>${r.map(cell => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody>
                    </table>
                    ${table.footnote ? `<div class="pdf-foot">${esc(table.footnote)}</div>` : ""}
                ` : ""}

                <div class="pdf-section-label">2. AI Analytical Interpretation (${esc(interp.provider || "grounded-rag")})</div>
                <div class="pdf-interp">${formatRichText(interp.narrative || "")}</div>
                ${Array.isArray(interp.keyTakeaways) && interp.keyTakeaways.length > 0 ? `
                    <ul>${interp.keyTakeaways.map(t => `<li>${esc(t)}</li>`).join("")}</ul>
                ` : ""}

                <div class="pdf-meta">
                    <strong>Methodology:</strong> ${esc(meth.title || "")} — <code>${esc(meth.formula || "")}</code><br>
                    <strong>Data Source:</strong> ${esc(prov.dataSource || "JSE ETF Analyzer Database")} |
                    <strong>Freshness:</strong> ${esc(prov.freshnessTimestamp || msg.timestamp)}
                </div>
            </div>
        `;
    }).join("");

    const printDocHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>${esc(title)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 28px; line-height: 1.5; }
  .header { border-bottom: 2px solid #0284c7; padding-bottom: 12px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: flex-end; }
  .header h1 { margin: 0; font-size: 20px; color: #0f172a; }
  .header .sub { font-size: 11px; color: #475569; margin-top: 4px; }
  .pdf-block { border: 1px solid #cbd5e1; border-radius: 8px; padding: 16px; margin-bottom: 18px; page-break-inside: avoid; }
  .pdf-q { font-size: 11px; font-weight: 700; color: #0284c7; text-transform: uppercase; margin-bottom: 4px; }
  h2 { margin: 0 0 12px 0; font-size: 16px; color: #0f172a; }
  .pdf-section-label { font-size: 11px; font-weight: 800; text-transform: uppercase; color: #334155; margin: 12px 0 6px 0; letter-spacing: 0.4px; }
  .pdf-metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; margin-bottom: 10px; }
  .pdf-metric { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 10px; }
  .pdf-metric span { display: block; font-size: 10px; color: #64748b; text-transform: uppercase; }
  .pdf-metric strong { font-size: 13px; color: #0f172a; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; margin-top: 8px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
  th { background: #f1f5f9; font-weight: 700; }
  .pdf-foot { font-size: 10px; color: #64748b; margin-top: 4px; }
  .pdf-interp { background: #f0f9ff; border-left: 3px solid #0284c7; padding: 10px 12px; font-size: 12px; }
  .pdf-meta { margin-top: 10px; padding-top: 8px; border-top: 1px solid #e2e8f0; font-size: 10px; color: #475569; }
  .disclaimer { margin-top: 20px; padding: 12px; background: #fffbeb; border: 1px solid #f59e0b; border-radius: 6px; font-size: 10.5px; color: #78350f; }
  @media print { .no-print { display: none; } }
</style>
</head>
<body>
  <div class="header">
    <div>
      <h1>${esc(title)}</h1>
      <div class="sub">JSE ETF Analyzer · Retrieval-Augmented AI Investment Research Analyst · Portfolio Context: ${esc(chosen.name)} (R ${Math.round(chosen.capitalZar).toLocaleString("en-ZA")})</div>
    </div>
    <div class="sub">Generated: ${esc(generatedAt)}</div>
  </div>
  ${sectionsHtml}
  <div class="disclaimer">
    <strong>Statutory FAIS &amp; Non-Guarantee Disclosure:</strong> All financial metrics are calculated deterministically from platform JSE EOD price histories and issuer factsheet disclosures. AI interpretation explains verified figures only and never invents data. Past performance does not guarantee future results, and this report does not constitute personalised or regulated financial advice under the South African FAIS Act.
  </div>
  <script>window.onload = function() { setTimeout(function() { window.print(); }, 250); };</script>
</body>
</html>`;

    const win = typeof window !== "undefined" ? window.open("", "_blank", "width=960,height=780") : null;
    if (win) {
        win.document.open();
        win.document.write(printDocHtml);
        win.document.close();
        return true;
    }

    // Fallback download as HTML research dossier if popup blocked
    try {
        const blob = new Blob([printDocHtml], { type: "text/html;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `JSE_AI_Research_Report_${new Date().toISOString().slice(0, 10)}.html`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return true;
    } catch (_) {
        return false;
    }
}

// ─── MESSAGE CARD RENDERER ───────────────────────────────────────────────────

function renderAnalystMessageHtml(msg, index) {
    const facts = msg.factualData || {};
    const table = facts.summaryTable;
    const interp = msg.aiInterpretation || {};
    const meth = msg.methodology || {};
    const prov = msg.provenance || {};
    const matchedEtfs = facts.matchedEtfs || [];
    const actions = msg.actions || [];

    const freshnessFmt = prov.freshnessTimestamp
        ? new Date(prov.freshnessTimestamp).toLocaleString("en-ZA", { dateStyle: "medium", timeStyle: "short" })
        : "Live Session";

    return `
        <article class="aira-turn" data-msg-id="${esc(msg.id)}">
            <!-- User Question Bubble -->
            <div class="aira-user-q">
                <span class="aira-user-badge">YOU</span>
                <div class="aira-user-text">${esc(msg.query)}</div>
            </div>

            <!-- Analyst Grounded Response -->
            <div class="aira-answer-card">
                <div class="aira-answer-head">
                    <div>
                        <span class="aira-intent-pill">${esc(msg.intent.replace(/_/g, " "))}</span>
                        <h4>${esc(msg.title)}</h4>
                    </div>
                    <button type="button" class="aira-pdf-mini-btn" data-export-msg-idx="${index}" title="Export this research brief to PDF">
                        <i data-lucide="file-down" style="width:12px;height:12px;"></i> Export PDF
                    </button>
                </div>

                <!-- BLOCK 1: VERIFIED PLATFORM DATA (STRICTLY FACTUAL) -->
                <div class="aira-block aira-block-facts">
                    <div class="aira-block-label">
                        <i data-lucide="database" style="width:13px;height:13px;color:#2ec282;"></i>
                        <span>Verified Platform Data &amp; Supporting Metrics</span>
                        <span class="aira-tag-factual">FACTUAL &bull; DETERMINISTIC</span>
                    </div>

                    ${Array.isArray(facts.keyMetrics) && facts.keyMetrics.length > 0 ? `
                        <div class="aira-metric-grid">
                            ${facts.keyMetrics.map(m => `
                                <div class="aira-metric-box">
                                    <span>${esc(m.label)}</span>
                                    <strong>${esc(m.value)}</strong>
                                </div>
                            `).join("")}
                        </div>
                    ` : ""}

                    ${table && Array.isArray(table.columns) && Array.isArray(table.rows) ? `
                        <div class="aira-table-wrap">
                            <table class="aira-table">
                                <thead>
                                    <tr>${table.columns.map(col => `<th>${esc(col)}</th>`).join("")}</tr>
                                </thead>
                                <tbody>
                                    ${table.rows.map(row => `
                                        <tr>${row.map(cell => `<td>${esc(cell)}</td>`).join("")}</tr>
                                    `).join("")}
                                </tbody>
                            </table>
                        </div>
                        ${table.footnote ? `<div class="aira-footnote">${esc(table.footnote)}</div>` : ""}
                    ` : ""}

                    ${matchedEtfs.length > 0 ? `
                        <div class="aira-profile-links">
                            <span class="aira-links-label">Verified ETF Profiles:</span>
                            ${matchedEtfs.map(e => `
                                <button type="button" class="aira-etf-link-btn" data-open-etf="${esc(e.ticker)}">
                                    <strong>${esc(e.ticker)}</strong> <span>${esc((e.name || "").slice(0, 26))}</span> →
                                </button>
                            `).join("")}
                        </div>
                    ` : ""}
                </div>

                <!-- BLOCK 2: AI INTERPRETATION (CLEARLY SEPARATED FROM RAW FACTS) -->
                <div class="aira-block aira-block-ai">
                    <div class="aira-block-label">
                        <i data-lucide="sparkles" style="width:13px;height:13px;color:#e2bc69;"></i>
                        <span>AI Analytical Interpretation</span>
                        <span class="aira-tag-ai">AI INTERPRETATION &bull; ${esc(interp.model || "RAG Grounded")}</span>
                    </div>
                    <div class="aira-narrative">${formatRichText(interp.narrative || "")}</div>

                    ${Array.isArray(interp.keyTakeaways) && interp.keyTakeaways.length > 0 ? `
                        <ul class="aira-takeaways">
                            ${interp.keyTakeaways.map(t => `<li>${esc(t)}</li>`).join("")}
                        </ul>
                    ` : ""}

                    ${Array.isArray(interp.caveats) && interp.caveats.length > 0 ? `
                        <div class="aira-caveats">
                            <strong>Analytical Caveats:</strong> ${interp.caveats.map(c => esc(c)).join(" • ")}
                        </div>
                    ` : ""}
                </div>

                <!-- ACTION BUTTONS (COMPARE, PROFILE, PORTFOLIO DOCTOR) -->
                ${actions.length > 0 ? `
                    <div class="aira-actions-row">
                        ${actions.map(act => {
                            if (act.type === "compare_etfs" && Array.isArray(act.tickers)) {
                                return `<button type="button" class="aira-action-btn primary" data-compare-tickers="${esc(act.tickers.join(","))}"><i data-lucide="git-compare" style="width:12px;height:12px;"></i> ${esc(act.label)}</button>`;
                            }
                            if (act.type === "open_doctor") {
                                return `<button type="button" class="aira-action-btn accent" data-open-doctor="true"><i data-lucide="stethoscope" style="width:12px;height:12px;"></i> ${esc(act.label)}</button>`;
                            }
                            if (act.type === "export_pdf") {
                                return `<button type="button" class="aira-action-btn" data-export-msg-idx="${index}"><i data-lucide="file-down" style="width:12px;height:12px;"></i> ${esc(act.label)}</button>`;
                            }
                            if (act.type === "view_etf" && act.ticker) {
                                return `<button type="button" class="aira-action-btn" data-open-etf="${esc(act.ticker)}"><i data-lucide="bar-chart-2" style="width:12px;height:12px;"></i> ${esc(act.label)}</button>`;
                            }
                            return "";
                        }).join("")}
                    </div>
                ` : ""}

                <!-- BLOCK 3: METHODOLOGY & DATA FRESHNESS -->
                <details class="aira-methodology-details">
                    <summary>
                        <span><i data-lucide="calculator" style="width:12px;height:12px;"></i> Calculation Methodology &amp; Data Freshness</span>
                        <span class="aira-freshness-tag">Source: ${esc(prov.dataSource || "JSE Database")} &bull; Updated: ${esc(freshnessFmt)}</span>
                    </summary>
                    <div class="aira-methodology-body">
                        <div><strong>${esc(meth.title || "Quantitative Methodology")}</strong></div>
                        ${meth.formula ? `<div class="aira-formula"><code>${esc(meth.formula)}</code></div>` : ""}
                        ${Array.isArray(meth.steps) ? `<ol>${meth.steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}
                        <div class="aira-prov-grid">
                            <span><strong>Catalog Coverage:</strong> ${esc(prov.etfHistoryCoverage || `${prov.catalogCount || 0} JSE ETFs`)}</span>
                            <span><strong>Risk-Free Benchmark:</strong> ${esc(meth.riskFreeRate || "7.50% SARB")}</span>
                            <span><strong>Timestamp:</strong> ${esc(prov.freshnessTimestamp || msg.timestamp)}</span>
                        </div>
                        <div class="aira-fais-line">${esc(prov.disclaimer || "")}</div>
                    </div>
                </details>
            </div>
        </article>
    `;
}

// ─── MAIN WORKSPACE RENDERER ─────────────────────────────────────────────────

export function renderAiResearchAnalyst(containerId = "ai-research-analyst-container") {
    const container = document.getElementById(containerId);
    if (!container) return;
    analystState.containerId = containerId;

    // Lazy-load saved account conversations + quota once
    if (!analystState.loadedUserId) {
        loadAnalystConversationsAndUsage().then(() => {
            if (document.getElementById(containerId)) renderAiResearchAnalyst(containerId);
        });
    }

    const { portfolios, chosen } = getSelectedPortfolioContext();
    const usage = analystState.usage;
    const quotaText = usage
        ? `${usage.dailyUsed}/${usage.dailyLimit} daily queries • ${usage.remainingMinute}/${usage.minuteLimit}/min`
        : "Server-side rate limits active";
    const ragModeLabel = usage?.llmConfigured ? "Hybrid RAG (Quant + Server Gemini)" : "Verified Deterministic RAG Engine";

    container.innerHTML = `
        <div class="aira-workspace" id="ai-investment-research-analyst-root">
            <!-- Left Sidebar: Account Research Threads & Portfolio Context -->
            <aside class="aira-sidebar">
                <div class="aira-side-head">
                    <h4>Saved Conversations</h4>
                    <button type="button" id="btn-aira-new-thread" class="aira-new-btn" title="Start a fresh research conversation">
                        + New
                    </button>
                </div>

                <div class="aira-context-box">
                    <label>Active Portfolio Context</label>
                    <button type="button" id="aira-portfolio-switcher-pill" class="pcs-quick-pill active" style="width:100%;justify-content:space-between;--pcol:${chosen.source === 'tfsa' ? '#2ec282' : '#d4a84b'};" title="Click or press Alt+P to switch active portfolio">
                        <span style="display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden;">
                            <span class="pcs-qp-dot" style="background:${chosen.source === 'tfsa' ? '#2ec282' : '#d4a84b'};flex-shrink:0;"></span>
                            <span class="pcs-qp-name" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(chosen.name)}</span>
                        </span>
                        <span style="font-size:9px;opacity:0.75;flex-shrink:0;">Alt+P</span>
                    </button>
                    <div class="aira-context-meta">
                        ${Object.entries(chosen.allocations || {}).slice(0, 5).map(([t, w]) => `<span class="aira-mini-chip">${esc(t)} ${Number(w).toFixed(0)}%</span>`).join("")}
                    </div>
                </div>

                <div class="aira-thread-list">
                    ${analystState.conversations.length === 0
                        ? `<div class="aira-empty-threads">Your research conversations are automatically saved to your account once you ask a question.</div>`
                        : analystState.conversations.map(c => `
                            <div class="aira-thread-item ${analystState.activeConversationId === c.id ? "active" : ""}" data-select-conv="${esc(c.id)}">
                                <div class="aira-thread-title">${esc(c.title)}</div>
                                <div class="aira-thread-meta">
                                    <span>${(c.messages || []).length} turn(s)</span>
                                    <button type="button" class="aira-thread-del" data-del-conv="${esc(c.id)}" title="Delete conversation">&times;</button>
                                </div>
                            </div>
                        `).join("")}
                </div>

                <div class="aira-usage-box">
                    <div style="font-size:10px;font-weight:800;color:#2ec282;display:flex;align-items:center;gap:5px;">
                        <i data-lucide="shield-check" style="width:12px;height:12px;"></i> Server-Side Key Isolation
                    </div>
                    <div style="font-size:10.5px;color:var(--text-secondary);margin-top:3px;">${esc(ragModeLabel)}</div>
                    <div style="font-size:10px;color:var(--text-muted);margin-top:2px;">${esc(quotaText)}</div>
                </div>
            </aside>

            <!-- Main Conversational Analyst Area -->
            <section class="aira-main">
                <div class="aira-header">
                    <div>
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                            <span class="aira-badge-rag">RAG &bull; ZERO HALLUCINATION</span>
                            <h3 style="margin:0;font-size:16.5px;font-weight:800;">AI Investment Research Analyst</h3>
                        </div>
                        <p style="margin:3px 0 0 0;font-size:11.5px;color:var(--text-muted);">
                            Grounded in live JSE ETF prices, 5-year EOD histories, TERs, distributions &amp; factsheet holdings. Facts are calculated deterministically and separated from AI interpretation.
                        </p>
                    </div>
                    <div class="aira-header-actions">
                        <button type="button" id="btn-aira-gen-report" class="aira-action-btn accent" ${analystState.loading ? "disabled" : ""}>
                            <i data-lucide="file-bar-chart" style="width:13px;height:13px;"></i> Generate Portfolio Report
                        </button>
                        <button type="button" id="btn-aira-export-pdf" class="aira-action-btn" ${analystState.messages.length === 0 ? "disabled" : ""}>
                            <i data-lucide="file-down" style="width:13px;height:13px;"></i> Export PDF
                        </button>
                    </div>
                </div>

                <!-- Sample Prompt Chips -->
                <div class="aira-prompts-bar">
                    ${ANALYST_SAMPLE_QUESTIONS.map(p => `
                        <button type="button" class="aira-prompt-chip" data-sample-q="${esc(p.query)}">${esc(p.label)}</button>
                    `).join("")}
                </div>

                ${analystState.error ? `
                    <div class="aira-error-banner">
                        <i data-lucide="alert-circle" style="width:14px;height:14px;"></i>
                        <span>${esc(analystState.error)}</span>
                    </div>
                ` : ""}

                <!-- Messages Feed -->
                <div class="aira-messages" id="aira-messages-feed">
                    ${analystState.messages.length === 0 && !analystState.loading ? `
                        <div class="aira-welcome">
                            <i data-lucide="message-square-code" style="width:32px;height:32px;color:var(--accent);"></i>
                            <h4>Ask the JSE ETF Research Analyst Anything</h4>
                            <p>Try asking about 5-year risk-adjusted returns, comparing Satrix Top 40 vs Capped All Share, checking your look-through Naspers exposure, testing a 10% Rand depreciation shock, or auditing portfolio correlations.</p>
                        </div>
                    ` : analystState.messages.map((m, i) => renderAnalystMessageHtml(m, i)).join("")}

                    ${analystState.loading ? `
                        <div class="aira-loading-row">
                            <div class="sankey-spinner" style="width:18px;height:18px;"></div>
                            <span>Retrieving verified JSE ETF data &amp; running deterministic quantitative calculations...</span>
                        </div>
                    ` : ""}
                </div>

                <!-- Input Composer -->
                <form class="aira-composer" id="aira-composer-form">
                    <input type="text" id="aira-query-input" class="aira-input" maxlength="2000"
                        placeholder="Ask e.g. 'Compare Satrix Top 40 and Capped All Share ETFs' or 'How much Naspers exposure do I have?'"
                        ${analystState.loading ? "disabled" : ""} />
                    <button type="submit" id="btn-aira-send" class="aira-send-btn" ${analystState.loading ? "disabled" : ""}>
                        <i data-lucide="send" style="width:14px;height:14px;"></i> Ask Analyst
                    </button>
                </form>
            </section>
        </div>
    `;

    bindAnalystEvents(container);
    if (typeof window !== "undefined" && window.lucide && window.lucide.createIcons) {
        window.lucide.createIcons();
    }
    const feed = container.querySelector("#aira-messages-feed");
    if (feed && analystState.messages.length > 0) {
        feed.scrollTop = feed.scrollHeight;
    }
}

function bindAnalystEvents(container) {
    const form = container.querySelector("#aira-composer-form");
    const input = container.querySelector("#aira-query-input");
    if (form && input) {
        form.addEventListener("submit", (e) => {
            e.preventDefault();
            const q = input.value.trim();
            if (q) {
                input.value = "";
                submitAnalystQuery(q);
            }
        });
    }

    container.querySelectorAll(".aira-prompt-chip").forEach(btn => {
        btn.addEventListener("click", () => {
            const q = btn.getAttribute("data-sample-q");
            if (q) submitAnalystQuery(q);
        });
    });

    const newBtn = container.querySelector("#btn-aira-new-thread");
    if (newBtn) {
        newBtn.addEventListener("click", () => {
            analystState.activeConversationId = null;
            analystState.messages = [];
            analystState.error = null;
            renderAiResearchAnalyst(analystState.containerId);
        });
    }

    const switchPill = container.querySelector("#aira-portfolio-switcher-pill");
    if (switchPill) {
        switchPill.addEventListener("click", () => {
            if (typeof window !== "undefined" && typeof window.openPortfolioSwitcherModal === "function") {
                window.openPortfolioSwitcherModal("all");
            }
        });
    }

    const genRepBtn = container.querySelector("#btn-aira-gen-report");
    if (genRepBtn) {
        genRepBtn.addEventListener("click", () => {
            submitAnalystQuery("Generate a comprehensive portfolio analysis report for my active portfolio.", { isReport: true });
        });
    }

    const exportAllBtn = container.querySelector("#btn-aira-export-pdf");
    if (exportAllBtn) {
        exportAllBtn.addEventListener("click", () => {
            const activeConv = analystState.conversations.find(c => c.id === analystState.activeConversationId);
            exportAnalystResearchToPdf(analystState.messages, activeConv?.title || "JSE ETF AI Research Conversation Report");
        });
    }

    container.querySelectorAll("[data-export-msg-idx]").forEach(btn => {
        btn.addEventListener("click", () => {
            const idx = Number(btn.getAttribute("data-export-msg-idx"));
            const msg = analystState.messages[idx];
            if (msg) exportAnalystResearchToPdf([msg], msg.title);
        });
    });

    container.querySelectorAll("[data-select-conv]").forEach(item => {
        item.addEventListener("click", (e) => {
            if (e.target.closest("[data-del-conv]")) return;
            const cid = item.getAttribute("data-select-conv");
            const found = analystState.conversations.find(c => c.id === cid);
            if (found) {
                analystState.activeConversationId = found.id;
                analystState.messages = found.messages || [];
                analystState.error = null;
                renderAiResearchAnalyst(analystState.containerId);
            }
        });
    });

    container.querySelectorAll("[data-del-conv]").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const cid = btn.getAttribute("data-del-conv");
            if (cid) deleteSavedAnalystConversation(cid);
        });
    });

    // Clickable ETF profile navigation
    container.querySelectorAll("[data-open-etf]").forEach(btn => {
        btn.addEventListener("click", () => {
            const ticker = btn.getAttribute("data-open-etf");
            if (!ticker) return;
            if (typeof window.activateTabAndPanel === "function") {
                window.activateTabAndPanel("analytics");
                if (typeof window.selectAnalyticsTicker === "function") window.selectAnalyticsTicker(ticker);
                else if (typeof window.showEtfDetails === "function") window.showEtfDetails(ticker);
            } else {
                window.location.href = `analytics.html?ticker=${encodeURIComponent(ticker)}`;
            }
        });
    });

    // Conversational Compare Tool launch
    container.querySelectorAll("[data-compare-tickers]").forEach(btn => {
        btn.addEventListener("click", () => {
            const list = (btn.getAttribute("data-compare-tickers") || "").split(",").filter(Boolean);
            if (list.length >= 2) {
                state.compareList = list.slice(0, 10);
                if (typeof saveCompareList === "function") saveCompareList();
                if (typeof window.activateTabAndPanel === "function") {
                    window.activateTabAndPanel("compare");
                    if (typeof window.renderCompareView === "function") window.renderCompareView();
                } else {
                    window.location.href = `compare.html?tickers=${encodeURIComponent(list.join(","))}`;
                }
            }
        });
    });

    // Open Portfolio Doctor
    container.querySelectorAll("[data-open-doctor]").forEach(btn => {
        btn.addEventListener("click", () => {
            if (typeof window.activateTabAndPanel === "function") {
                window.activateTabAndPanel("xray");
                setTimeout(() => {
                    const el = document.getElementById("xray-portfolio-doctor-container");
                    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
                }, 180);
            } else {
                window.location.href = "xray.html?focus=doctor";
            }
        });
    });
}

if (typeof subscribe === "function") {
    try {
        subscribe("activeUserPortfolio", () => {
            if (typeof document !== "undefined" && document.getElementById(analystState.containerId)) {
                renderAiResearchAnalyst(analystState.containerId);
            }
        });
    } catch (_) {}
}

if (typeof window !== "undefined") {
    window.renderAiResearchAnalyst = renderAiResearchAnalyst;
    window.submitAnalystQuery = submitAnalystQuery;
    window.exportAnalystResearchToPdf = exportAnalystResearchToPdf;
}
