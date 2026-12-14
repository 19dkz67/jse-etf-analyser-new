/**
 * js/modules/tracker/advancedTrackerWorkspaceUi.js
 * Prompt 09 — Advanced Portfolio Tracker & Investment Simulator Workspace UI
 *
 * Mounts seamlessly inside #tracker-panel to deliver:
 *   1. Multi-Portfolio Management (Retirement, Long-Term Growth, Income, Education, Speculative, TFSA)
 *   2. Complete Transaction Capture (BUY, SELL, DIVIDEND, DRIP, Brokerage Fees, Other Costs, Deposit/Withdraw)
 *   3. 10-Metric Institutional Performance Attribution (Market Value, Cost Basis, Realised/Unrealised G&L,
 *      Total Return, TWR, XIRR, CAGR, Dividend Income, Portfolio TER)
 *   4. Recurring Monthly & Once-Off Contributions Planner
 *   5. 6-Lever Interactive What-If Investment Simulator (with Baseline comparison & Chart.js)
 *   6. Benchmark Attribution (FTSE/JSE Top 40, All Share, S&P 500, MSCI World, Blended & Custom Blend)
 *   7. CSV & Excel (.xlsx / .xls) Transaction Importer with Downloadable Templates & Pre-Commit Validation
 *   8. Historical Valuation & Actual vs Original Strategy Drift Comparison
 *   9. Private Portfolio Security & Encryption Vault Controls
 */

import {
    PORTFOLIO_TEMPLATES,
    BENCHMARK_DEFINITIONS,
    resolveUniverseEtfs,
    computePortfolioPerformance,
    comparePortfolioAgainstBenchmark
} from "./portfolioAnalyticsEngine.js";
import { runInvestmentSimulation } from "./investmentSimulatorEngine.js";
import {
    generateCsvImportTemplate,
    generateExcelImportTemplate,
    parseAndValidateImportFile
} from "./transactionImporter.js";
import { escapeHtml } from "../../core/utils.js";

const KEY_PORTFOLIO_META = "jse_tracker_portfolio_meta_v1";
const KEY_VALUATION_SNAPSHOTS = "jse_tracker_valuation_history_v1";

// Module UI state (persisted across re-renders)
const uiState = {
    activeTab: "performance", // performance | simulator | benchmark | history | import | security
    selectedBenchmark: "top40",
    customBlend: { STX40: 35, STXWDM: 35, STXGVI: 20, GLD: 10 },
    simConfig: {
        lumpSumToday: 25000,
        monthlyContribution: 4000,
        extraMonthlyBoost: 1500,
        annualStepUpPct: 6,
        horizonYears: 10,
        reinvestDistributions: true,
        rebalanceAnnually: true,
        onceOffInjections: [{ year: 3, month: 6, amount: 50000, label: "Bonus / Tax Refund" }],
        allocations: null // initialized from active portfolio on first render
    },
    importPreview: null,
    importFileName: "",
    charts: {}
};

function fmtZar(n) {
    const val = Number(n || 0);
    const sign = val < 0 ? "-" : "";
    return `${sign}R ${Math.abs(val).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtZarCompact(n) {
    const val = Number(n || 0);
    const sign = val < 0 ? "-" : "";
    const abs = Math.abs(val);
    if (abs >= 1e6) return `${sign}R ${(abs / 1e6).toFixed(2)}m`;
    if (abs >= 1e4) return `${sign}R ${Math.round(abs).toLocaleString("en-ZA")}`;
    return `${sign}R ${abs.toLocaleString("en-ZA", { maximumFractionDigits: 0 })}`;
}

function fmtPct(n, showSign = true) {
    const val = Number(n || 0);
    const sign = showSign && val > 0 ? "+" : "";
    return `${sign}${val.toFixed(2)}%`;
}

function getScopedUserId() {
    if (typeof window !== "undefined" && window.currentUser && window.currentUser.id) {
        return String(window.currentUser.id);
    }
    return "guest_local";
}

function readPortfolioMetaMap() {
    try {
        const raw = localStorage.getItem(`${KEY_PORTFOLIO_META}_${getScopedUserId()}`)
            || localStorage.getItem(KEY_PORTFOLIO_META);
        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
}

function writePortfolioMetaMap(map) {
    try {
        localStorage.setItem(`${KEY_PORTFOLIO_META}_${getScopedUserId()}`, JSON.stringify(map));
    } catch (_) {}
}

function saveValuationSnapshot(portfolioId, perf) {
    try {
        const key = `${KEY_VALUATION_SNAPSHOTS}_${getScopedUserId()}`;
        const raw = localStorage.getItem(key);
        const all = raw ? JSON.parse(raw) : {};
        const list = Array.isArray(all[portfolioId]) ? all[portfolioId] : [];
        const today = perf.asOfDate;
        const entry = {
            date: today,
            marketValue: perf.marketValue,
            cashBalance: perf.cashBalance,
            totalAssets: perf.totalAssets,
            costBasis: perf.costBasis,
            twrPct: perf.twrPct,
            xirrPct: perf.xirrPct
        };
        const idx = list.findIndex(x => x.date === today);
        if (idx >= 0) list[idx] = entry;
        else list.push(entry);
        all[portfolioId] = list.slice(-365);
        localStorage.setItem(key, JSON.stringify(all));
    } catch (_) {}
}

function destroyChart(id) {
    if (uiState.charts[id]) {
        try { uiState.charts[id].destroy(); } catch (_) {}
        delete uiState.charts[id];
    }
}

function downloadBlob(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Resolves the target strategy allocations for the active portfolio from saved metadata,
 * saved user portfolios, or built-in templates.
 */
function resolveTargetAllocations(ctx) {
    const metaMap = readPortfolioMetaMap();
    const meta = metaMap[ctx.activePortfolioId];
    if (meta && meta.targetAllocations && Object.keys(meta.targetAllocations).length > 0) {
        return meta.targetAllocations;
    }
    const saved = (ctx.savedUserPortfolios || []).find(
        p => String(p.portfolio_id || p.id) === String(ctx.activePortfolioId)
    );
    if (saved && saved.allocations && Object.keys(saved.allocations).length > 0) {
        return saved.allocations;
    }
    if (PORTFOLIO_TEMPLATES[ctx.activePortfolioId]) {
        return PORTFOLIO_TEMPLATES[ctx.activePortfolioId].targetAllocations;
    }
    // Derive from current holdings if present
    if (ctx.holdingsData && ctx.holdingsData.length > 0) {
        const tot = ctx.holdingsData.reduce((s, h) => s + (Number(h.marketValue) || 0), 0);
        if (tot > 0) {
            const alloc = {};
            ctx.holdingsData.forEach(h => {
                alloc[h.ticker] = Math.round(((h.marketValue || 0) / tot) * 1000) / 10;
            });
            return alloc;
        }
    }
    return PORTFOLIO_TEMPLATES.growth.targetAllocations;
}

/**
 * Main entry point called by renderPortfolioTrackerView() in js/modules/tracker.js.
 */
export function renderAdvancedTrackerWorkspace(containerId, ctx) {
    const root = document.getElementById(containerId);
    if (!root) return;

    const universe = resolveUniverseEtfs(ctx.etfUniverse);
    const targetAllocations = resolveTargetAllocations(ctx);
    const metaMap = readPortfolioMetaMap();
    const activeMeta = metaMap[ctx.activePortfolioId] || null;

    // Filter active portfolio transactions & cash entries
    const activeTxs = (ctx.transactions || []).filter(t => ctx.matchesPortfolio(t, ctx.activePortfolioId));
    const activeCash = (ctx.cashLedger || []).filter(c => ctx.matchesPortfolio(c, ctx.activePortfolioId));

    // Run institutional performance engine
    const perf = computePortfolioPerformance({
        transactions: activeTxs,
        cashLedger: activeCash,
        etfUniverse: universe,
        targetAllocations
    });

    if (perf.eventsCount > 0) {
        saveValuationSnapshot(ctx.activePortfolioId, perf);
    }

    // Initialize simulator allocations from active portfolio or target strategy once per portfolio switch
    if (!uiState.simConfig.allocations || uiState._lastPortfolioId !== ctx.activePortfolioId) {
        uiState._lastPortfolioId = ctx.activePortfolioId;
        uiState.simConfig.allocations = { ...targetAllocations };
        if (activeMeta?.defaultMonthlyZar) {
            uiState.simConfig.monthlyContribution = activeMeta.defaultMonthlyZar;
        }
        if (activeMeta?.defaultBenchmark && BENCHMARK_DEFINITIONS[activeMeta.defaultBenchmark]) {
            uiState.selectedBenchmark = activeMeta.defaultBenchmark;
        }
    }

    const userPortfolios = ctx.savedUserPortfolios || [];
    const isAuthenticated = Boolean(typeof window !== "undefined" && window.currentUser && window.currentUser.id);
    const userEmail = isAuthenticated ? (window.currentUser.email || window.currentUser.name || "Authenticated User") : "Guest Sandbox";

    const tabs = [
        { id: "performance", label: "Performance & Transactions", icon: "bar-chart-3" },
        { id: "simulator", label: "Investment Simulator", icon: "sparkles" },
        { id: "benchmark", label: "Benchmarking", icon: "scale" },
        { id: "history", label: "History & Strategy vs Actual", icon: "git-compare" },
        { id: "import", label: "CSV / Excel Import", icon: "file-spreadsheet" },
        { id: "security", label: "Security & Privacy", icon: "lock" }
    ];

    root.innerHTML = `
        <div class="glass-box" style="border: 1px solid rgba(0, 242, 254, 0.22); border-radius: 12px; padding: 16px 18px; margin-bottom: 18px; background: rgba(10, 15, 28, 0.55);">
            <!-- Multi-Portfolio Management Bar (Prompt 09 §1) -->
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; padding-bottom: 12px; border-bottom: 1px solid var(--border-color); margin-bottom: 14px;">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <span style="font-size: 10px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.6px; display: inline-flex; align-items: center; gap: 5px;">
                        <i data-lucide="folders" style="width: 13px; height: 13px; color: var(--accent);"></i>
                        My Portfolios:
                    </span>
                    <button type="button" class="adv-port-pill" data-pid="ledger" style="padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; cursor: pointer; border: 1px solid ${ctx.activePortfolioId === 'ledger' ? 'var(--accent)' : 'var(--border-color)'}; background: ${ctx.activePortfolioId === 'ledger' ? 'rgba(0,242,254,0.16)' : 'rgba(255,255,255,0.04)'}; color: ${ctx.activePortfolioId === 'ledger' ? 'var(--accent)' : 'var(--text-secondary)'};">
                        Active Ledger
                    </button>
                    ${userPortfolios.slice(0, 6).map(p => {
                        const pid = String(p.portfolio_id || p.id);
                        const pname = escapeHtml(p.portfolio_name || p.name || "Portfolio");
                        const active = String(ctx.activePortfolioId) === pid;
                        const catBadge = metaMap[pid]?.category ? `<span style="opacity:0.75; font-weight:600; font-size:9.5px; margin-left:4px;">(${escapeHtml(metaMap[pid].category)})</span>` : "";
                        return `<button type="button" class="adv-port-pill" data-pid="${escapeHtml(pid)}" style="padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; cursor: pointer; border: 1px solid ${active ? '#34d399' : 'var(--border-color)'}; background: ${active ? 'rgba(16,185,129,0.16)' : 'rgba(255,255,255,0.04)'}; color: ${active ? '#34d399' : 'var(--text-secondary)'};">
                            ${pname}${catBadge}
                        </button>`;
                    }).join("")}
                </div>
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <span style="font-size: 10px; font-weight: 700; padding: 3px 9px; border-radius: 999px; background: ${isAuthenticated ? 'rgba(16,185,129,0.14)' : 'rgba(245,158,11,0.14)'}; color: ${isAuthenticated ? '#34d399' : '#f59e0b'}; border: 1px solid ${isAuthenticated ? 'rgba(16,185,129,0.35)' : 'rgba(245,158,11,0.35)'}; display: inline-flex; align-items: center; gap: 5px;">
                        <i data-lucide="shield-check" style="width: 11px; height: 11px;"></i>
                        ${isAuthenticated ? `Private Vault · ${escapeHtml(userEmail)}` : "AES-256-GCM Local Vault"}
                    </span>
                    <button type="button" id="adv-btn-open-report" style="padding: 6px 11px; border-radius: 7px; font-size: 11px; font-weight: 700; cursor: pointer; background: rgba(16,185,129,0.14); border: 1px solid rgba(16,185,129,0.4); color: #34d399; display: inline-flex; align-items: center; gap: 5px;">
                        <i data-lucide="file-bar-chart-2" style="width: 13px; height: 13px;"></i> PDF / Excel Report
                    </button>
                    <button type="button" id="adv-btn-new-portfolio" style="padding: 6px 12px; border-radius: 7px; font-size: 11px; font-weight: 800; cursor: pointer; border: none; background: linear-gradient(135deg, #00f2fe, #4facfe); color: #000; display: inline-flex; align-items: center; gap: 5px;">
                        <i data-lucide="plus" style="width: 13px; height: 13px;"></i> New Portfolio
                    </button>
                </div>
            </div>

            <!-- 6-Tab Navigation Strip -->
            <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 16px; border-bottom: 1px solid var(--border-color); padding-bottom: 10px;">
                ${tabs.map(t => {
                    const on = uiState.activeTab === t.id;
                    return `<button type="button" class="adv-tracker-tab-btn" data-adv-tab="${t.id}" style="padding: 7px 13px; border-radius: 7px; font-size: 11.5px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; border: 1px solid ${on ? 'rgba(0,242,254,0.45)' : 'var(--border-color)'}; background: ${on ? 'rgba(0,242,254,0.14)' : 'rgba(255,255,255,0.03)'}; color: ${on ? 'var(--accent)' : 'var(--text-secondary)'}; transition: all 0.15s;">
                        <i data-lucide="${t.icon}" style="width: 13px; height: 13px;"></i> ${t.label}
                    </button>`;
                }).join("")}
            </div>

            <!-- Active Tab Body -->
            <div id="adv-tracker-tab-body"></div>
        </div>
    `;

    // Wire portfolio pills & New Portfolio modal
    root.querySelectorAll(".adv-port-pill").forEach(btn => {
        btn.addEventListener("click", () => {
            const pid = btn.dataset.pid;
            if (pid && typeof ctx.onSelectPortfolio === "function") {
                ctx.onSelectPortfolio(pid);
            }
        });
    });

    root.querySelector("#adv-btn-open-report")?.addEventListener("click", () => {
        if (typeof window.openReportStudio === "function") {
            window.openReportStudio("portfolio_performance", { portfolioValue: perf.totalAssets > 0 ? perf.totalAssets : 250000 });
        }
    });

    root.querySelector("#adv-btn-new-portfolio")?.addEventListener("click", () => {
        openCreatePortfolioModal(ctx, universe);
    });

    // Wire 6 tab buttons
    root.querySelectorAll(".adv-tracker-tab-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            uiState.activeTab = btn.dataset.advTab;
            renderAdvancedTrackerWorkspace(containerId, ctx);
        });
    });

    const bodyEl = root.querySelector("#adv-tracker-tab-body");
    if (uiState.activeTab === "performance") {
        renderPerformanceAndTxTab(bodyEl, ctx, perf, universe, targetAllocations);
    } else if (uiState.activeTab === "simulator") {
        renderSimulatorTab(bodyEl, ctx, perf, universe, targetAllocations);
    } else if (uiState.activeTab === "benchmark") {
        renderBenchmarkTab(bodyEl, ctx, perf, universe);
    } else if (uiState.activeTab === "history") {
        renderHistoryAndStrategyTab(bodyEl, ctx, perf, universe, targetAllocations);
    } else if (uiState.activeTab === "import") {
        renderImportTab(bodyEl, ctx, activeTxs, activeCash, universe);
    } else if (uiState.activeTab === "security") {
        renderSecurityTab(bodyEl, ctx, perf, isAuthenticated, userEmail);
    }

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}

// ─── TAB 1: INSTITUTIONAL 10-METRIC PERFORMANCE & EXTENDED TRANSACTION ENTRY ──
function renderPerformanceAndTxTab(el, ctx, perf, universe, targetAllocations) {
    const helpDot = (key) => (typeof window !== "undefined" && typeof window.renderHelpIcon === "function") ? window.renderHelpIcon(key) : "";
    const kpiCards = [
        { label: "Market Value", val: fmtZar(perf.marketValue), sub: `Total Assets: ${fmtZar(perf.totalAssets)}`, color: "#00f2fe" },
        { label: "Cost Basis", val: fmtZar(perf.costBasis), sub: `Brokerage + Other: ${fmtZar(perf.totalTransactionCosts)}`, color: "#94a3b8" },
        { label: "Realised G&L", val: fmtZar(perf.realizedGain), sub: "Closed sale lots (net of fees)", color: perf.realizedGain >= 0 ? "#10b981" : "#ef4444" },
        { label: "Unrealised G&L", val: `${fmtZar(perf.unrealizedGain)}`, sub: fmtPct(perf.unrealizedGainPct), color: perf.unrealizedGain >= 0 ? "#10b981" : "#ef4444" },
        { label: "Total Return", val: fmtPct(perf.totalReturnPct), sub: fmtZar(perf.totalReturnZar), color: perf.totalReturnZar >= 0 ? "#34d399" : "#f87171" },
        { label: `Time-Weighted (TWR) ${helpDot("twr")}`, val: fmtPct(perf.twrPct), sub: "Cashflow-neutral skill return", color: perf.twrPct >= 0 ? "#38bdf8" : "#f87171" },
        { label: `Money-Weighted (XIRR) ${helpDot("xirr")}`, val: fmtPct(perf.xirrPct), sub: "Annualised investor IRR", color: perf.xirrPct >= 0 ? "#a855f7" : "#f87171" },
        { label: `Portfolio CAGR ${helpDot("cagr")}`, val: fmtPct(perf.cagrPct), sub: `${perf.elapsedYears}y holding horizon`, color: "#f59e0b" },
        { label: `Dividend Income ${helpDot("drip")}`, val: fmtZar(perf.dividendIncome), sub: `Cash ${fmtZar(perf.dividendCash)} · DRIP ${fmtZar(perf.dividendDrip)}`, color: "#34d399" },
        { label: `Portfolio TER ${helpDot("ter")}`, val: `${perf.portfolioTerPct.toFixed(2)}%`, sub: `Est. ${fmtZar(perf.estimatedAnnualTerZar)}/yr drag`, color: "#e2e8f0" }
    ];

    const etfOptions = universe
        .slice()
        .sort((a, b) => String(a.ticker).localeCompare(String(b.ticker)))
        .map(e => `<option value="${escapeHtml(e.ticker)}">${escapeHtml(e.ticker)} — ${escapeHtml(e.name || e.ticker)}</option>`)
        .join("");

    el.innerHTML = `
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(165px, 1fr)); gap: 10px; margin-bottom: 16px;">
            ${kpiCards.map(k => `
                <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-left: 3px solid ${k.color}; border-radius: 8px; padding: 10px 12px;">
                    <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.4px;">${k.label}</div>
                    <div style="font-size: 14px; font-weight: 800; color: ${k.color}; margin: 4px 0 2px;">${k.val}</div>
                    <div style="font-size: 10px; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${escapeHtml(k.sub)}">${k.sub}</div>
                </div>
            `).join("")}
        </div>

        <!-- Extended Institutional Transaction Capture (BUY / SELL / DIVIDEND / DRIP / DEPOSIT / WITHDRAW + Brokerage & Other Costs) -->
        <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 12px;">
                <div>
                    <h4 style="margin: 0; font-size: 12.5px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.4px;">
                        Quick Institutional Transaction Entry (All 7 Event Types)
                    </h4>
                    <span style="font-size: 10.5px; color: var(--text-muted);">Log ETF Purchases, Sales, Distribution Receipts, DRIP Reinvestments, Brokerage Fees, Other Transaction Costs, and Cash Flows.</span>
                </div>
                ${perf.eventsCount === 0 ? `
                    <button type="button" id="adv-seed-sample-btn" style="padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; background: rgba(168,85,247,0.16); border: 1px solid rgba(168,85,247,0.4); color: #c084fc;">
                        Load Sample Multi-Year History
                    </button>
                ` : ""}
            </div>

            <form id="adv-quick-tx-form" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; align-items: end;">
                <div>
                    <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 3px;">Event Type</label>
                    <select id="adv-tx-type" style="width: 100%; padding: 7px 8px; font-size: 11.5px; border-radius: 6px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary);">
                        <option value="BUY">BUY (ETF Purchase)</option>
                        <option value="SELL">SELL (ETF Sale)</option>
                        <option value="DIVIDEND">DIVIDEND (Cash Distribution)</option>
                        <option value="DRIP">DRIP (Reinvested Distribution)</option>
                        <option value="DEPOSIT">DEPOSIT (Cash In)</option>
                        <option value="WITHDRAW">WITHDRAW (Cash Out)</option>
                    </select>
                </div>
                <div>
                    <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 3px;">Date</label>
                    <input type="date" id="adv-tx-date" value="${new Date().toISOString().slice(0, 10)}" required style="width: 100%; padding: 6.5px 8px; font-size: 11.5px; border-radius: 6px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary); color-scheme: dark; box-sizing: border-box;">
                </div>
                <div id="adv-tx-ticker-wrap">
                    <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 3px;">JSE ETF</label>
                    <select id="adv-tx-ticker" style="width: 100%; padding: 7px 8px; font-size: 11.5px; border-radius: 6px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary);">
                        ${etfOptions}
                    </select>
                </div>
                <div id="adv-tx-qty-wrap">
                    <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 3px;">Shares / Qty</label>
                    <input type="number" id="adv-tx-qty" step="any" min="0" value="100" style="width: 100%; padding: 6.5px 8px; font-size: 11.5px; border-radius: 6px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary); box-sizing: border-box;">
                </div>
                <div id="adv-tx-price-wrap">
                    <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 3px;">Unit Price (ZAR)</label>
                    <input type="number" id="adv-tx-price" step="0.01" min="0" value="80.00" style="width: 100%; padding: 6.5px 8px; font-size: 11.5px; border-radius: 6px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary); box-sizing: border-box;">
                </div>
                <div id="adv-tx-amount-wrap" style="display:none;">
                    <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 3px;">Total Amount (ZAR)</label>
                    <input type="number" id="adv-tx-amount" step="0.01" min="0" value="10000" style="width: 100%; padding: 6.5px 8px; font-size: 11.5px; border-radius: 6px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary); box-sizing: border-box;">
                </div>
                <div>
                    <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 3px;">Brokerage Fee (R)</label>
                    <input type="number" id="adv-tx-brokerage" step="0.01" min="0" value="25.00" style="width: 100%; padding: 6.5px 8px; font-size: 11.5px; border-radius: 6px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary); box-sizing: border-box;">
                </div>
                <div>
                    <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 3px;">Other Costs (STT/VAT)</label>
                    <input type="number" id="adv-tx-other-costs" step="0.01" min="0" value="18.50" style="width: 100%; padding: 6.5px 8px; font-size: 11.5px; border-radius: 6px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary); box-sizing: border-box;">
                </div>
                <div>
                    <button type="submit" id="adv-btn-log-tx" style="width: 100%; padding: 8px 12px; border-radius: 6px; font-size: 11.5px; font-weight: 800; border: none; cursor: pointer; background: linear-gradient(135deg, #10b981, #059669); color: #fff;">
                        Record Event
                    </button>
                </div>
            </form>
            <div id="adv-tx-feedback" style="margin-top: 8px; font-size: 11px; color: #34d399; display: none;"></div>
        </div>
    `;

    // Auto-fill unit price from Central Data Repository when ticker changes
    const typeSel = el.querySelector("#adv-tx-type");
    const tkSel = el.querySelector("#adv-tx-ticker");
    const priceIn = el.querySelector("#adv-tx-price");
    const syncPrice = () => {
        const rec = universe.find(u => u.ticker === tkSel?.value);
        if (rec && Number(rec.price) > 0 && priceIn) priceIn.value = Number(rec.price).toFixed(2);
    };
    if (tkSel && tkSel.options.length > 0) {
        const stx = Array.from(tkSel.options).find(o => o.value === "STX40");
        if (stx) tkSel.value = "STX40";
        syncPrice();
    }
    tkSel?.addEventListener("change", syncPrice);

    const toggleFields = () => {
        const t = typeSel?.value || "BUY";
        const isCashOnly = t === "DEPOSIT" || t === "WITHDRAW";
        const isDivCash = t === "DIVIDEND";
        el.querySelector("#adv-tx-ticker-wrap").style.display = isCashOnly ? "none" : "block";
        el.querySelector("#adv-tx-qty-wrap").style.display = (isCashOnly || isDivCash) ? "none" : "block";
        el.querySelector("#adv-tx-price-wrap").style.display = (isCashOnly || isDivCash) ? "none" : "block";
        el.querySelector("#adv-tx-amount-wrap").style.display = (isCashOnly || isDivCash) ? "block" : "none";
    };
    typeSel?.addEventListener("change", toggleFields);
    toggleFields();

    el.querySelector("#adv-quick-tx-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const type = typeSel.value;
        const date = el.querySelector("#adv-tx-date").value;
        const ticker = tkSel.value;
        const qty = parseFloat(el.querySelector("#adv-tx-qty").value || 0);
        const price = parseFloat(el.querySelector("#adv-tx-price").value || 0);
        const amount = parseFloat(el.querySelector("#adv-tx-amount").value || 0);
        const brokerage_fees = parseFloat(el.querySelector("#adv-tx-brokerage").value || 0);
        const other_costs = parseFloat(el.querySelector("#adv-tx-other-costs").value || 0);

        const rec = {
            date,
            type,
            ticker: (type === "DEPOSIT" || type === "WITHDRAW") ? "" : ticker,
            quantity: (type === "DEPOSIT" || type === "WITHDRAW" || type === "DIVIDEND") ? 0 : qty,
            price: (type === "DEPOSIT" || type === "WITHDRAW" || type === "DIVIDEND") ? 0 : price,
            amount: (type === "DEPOSIT" || type === "WITHDRAW" || type === "DIVIDEND") ? amount : (qty * price),
            brokerage_fees,
            other_costs,
            notes: `Recorded via Advanced Portfolio Tracker (${type})`
        };

        if (typeof ctx.onCommitTransactions === "function") {
            await ctx.onCommitTransactions([rec]);
            const fb = el.querySelector("#adv-tx-feedback");
            if (fb) {
                fb.textContent = `✓ Recorded ${type} ${rec.ticker || ""} on ${date}. Recalculated XIRR, TWR, Cost Basis & Holdings.`;
                fb.style.display = "block";
            }
        }
    });

    el.querySelector("#adv-seed-sample-btn")?.addEventListener("click", async () => {
        const sample = [
            { date: "2024-03-15", type: "DEPOSIT", ticker: "", quantity: 0, price: 0, amount: 100000, brokerage_fees: 0, other_costs: 0, notes: "Initial funding deposit" },
            { date: "2024-03-18", type: "BUY", ticker: "STX40", quantity: 450, price: 69.50, amount: 31275, brokerage_fees: 78.19, other_costs: 98.40, notes: "Core SA Top 40 allocation" },
            { date: "2024-03-18", type: "BUY", ticker: "STXWDM", quantity: 420, price: 85.40, amount: 35868, brokerage_fees: 89.67, other_costs: 112.10, notes: "Global MSCI World allocation" },
            { date: "2024-03-18", type: "BUY", ticker: "STXGVI", quantity: 260, price: 82.00, amount: 21320, brokerage_fees: 53.30, other_costs: 62.50, notes: "SA Government Bond ballast" },
            { date: "2024-10-15", type: "DIVIDEND", ticker: "STX40", quantity: 0, price: 0, amount: 895.00, brokerage_fees: 0, other_costs: 179.00, notes: "Distribution receipt (net of DWT)" },
            { date: "2025-01-15", type: "DEPOSIT", ticker: "", quantity: 0, price: 0, amount: 25000, brokerage_fees: 0, other_costs: 0, notes: "Annual top-up contribution" },
            { date: "2025-01-16", type: "BUY", ticker: "SYG500", quantity: 200, price: 108.50, amount: 21700, brokerage_fees: 54.25, other_costs: 69.10, notes: "S&P 500 growth tilt" },
            { date: "2025-06-20", type: "DRIP", ticker: "STXWDM", quantity: 5.2, price: 93.20, amount: 484.64, brokerage_fees: 0, other_costs: 0, notes: "Reinvested distribution (DRIP)" },
            { date: "2025-11-10", type: "SELL", ticker: "STX40", quantity: 80, price: 79.80, amount: 6384, brokerage_fees: 22.40, other_costs: 18.10, notes: "Rebalance trim (realised gain)" }
        ];
        if (typeof ctx.onCommitTransactions === "function") {
            await ctx.onCommitTransactions(sample);
        }
    });
}

// ─── TAB 2: INTERACTIVE 6-LEVER WHAT-IF INVESTMENT SIMULATOR & CONTRIBUTIONS ──
function renderSimulatorTab(el, ctx, perf, universe, targetAllocations) {
    const cfg = uiState.simConfig;
    const startingVal = perf.totalAssets > 0 ? perf.totalAssets : 100000;
    const result = runInvestmentSimulation({
        startingValue: startingVal,
        lumpSumToday: cfg.lumpSumToday,
        monthlyContribution: cfg.monthlyContribution,
        extraMonthlyBoost: cfg.extraMonthlyBoost,
        annualStepUpPct: cfg.annualStepUpPct,
        onceOffInjections: cfg.onceOffInjections,
        reinvestDistributions: cfg.reinvestDistributions,
        rebalanceAnnually: cfg.rebalanceAnnually,
        allocations: cfg.allocations,
        baselineAllocations: targetAllocations,
        horizonYears: cfg.horizonYears,
        etfUniverse: universe
    });
    const s = result.summary;
    const allocEntries = Object.entries(cfg.allocations || {});
    const allocSum = allocEntries.reduce((acc, [, v]) => acc + (Number(v) || 0), 0);

    el.innerHTML = `
        <div style="display: grid; grid-template-columns: minmax(290px, 1fr) minmax(360px, 1.5fr); gap: 16px; align-items: start;">
            <!-- Left: Controls (6 What-If Levers + Contributions + Allocations) -->
            <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px; display: flex; flex-direction: column; gap: 12px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <h4 style="margin: 0; font-size: 12px; font-weight: 800; color: var(--accent); text-transform: uppercase;">What-If Scenario Levers</h4>
                    <span style="font-size: 10px; color: var(--text-muted);">Base Value: ${fmtZarCompact(startingVal)}</span>
                </div>

                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
                    <div>
                        <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 3px;">1. Lump Sum Today (R)</label>
                        <input type="number" id="sim-lump-sum" min="0" step="5000" value="${cfg.lumpSumToday}" style="width: 100%; padding: 6px 8px; font-size: 11.5px; border-radius: 6px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary); box-sizing: border-box;">
                    </div>
                    <div>
                        <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 3px;">2. Monthly Invest (R/mo)</label>
                        <input type="number" id="sim-monthly" min="0" step="500" value="${cfg.monthlyContribution}" style="width: 100%; padding: 6px 8px; font-size: 11.5px; border-radius: 6px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary); box-sizing: border-box;">
                    </div>
                    <div>
                        <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 3px;">3a. Monthly Boost (+R/mo)</label>
                        <input type="number" id="sim-boost" min="0" step="250" value="${cfg.extraMonthlyBoost}" style="width: 100%; padding: 6px 8px; font-size: 11.5px; border-radius: 6px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary); box-sizing: border-box;">
                    </div>
                    <div>
                        <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 3px;">3b. Annual Step-Up (%/yr)</label>
                        <input type="number" id="sim-stepup" min="0" max="25" step="1" value="${cfg.annualStepUpPct}" style="width: 100%; padding: 6px 8px; font-size: 11.5px; border-radius: 6px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary); box-sizing: border-box;">
                    </div>
                </div>

                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
                    <div>
                        <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 3px;">Horizon (Years)</label>
                        <select id="sim-horizon" style="width: 100%; padding: 6px 8px; font-size: 11.5px; border-radius: 6px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary);">
                            ${[1, 3, 5, 10, 15, 20, 25, 30].map(y => `<option value="${y}" ${cfg.horizonYears === y ? "selected" : ""}>${y} Years</option>`).join("")}
                        </select>
                    </div>
                    <div style="display: flex; flex-direction: column; justify-content: center; gap: 6px; padding-top: 10px;">
                        <label style="display: flex; align-items: center; gap: 6px; font-size: 10.5px; font-weight: 700; color: #34d399; cursor: pointer;">
                            <input type="checkbox" id="sim-drip" ${cfg.reinvestDistributions ? "checked" : ""} style="accent-color: #10b981;"> 4. Reinvest Distributions (DRIP)
                        </label>
                        <label style="display: flex; align-items: center; gap: 6px; font-size: 10.5px; font-weight: 700; color: #38bdf8; cursor: pointer;">
                            <input type="checkbox" id="sim-rebal" ${cfg.rebalanceAnnually ? "checked" : ""} style="accent-color: #38bdf8;"> 6. Rebalance Annually
                        </label>
                    </div>
                </div>

                <!-- Once-Off Scheduled Investments (Prompt 09 §4) -->
                <div style="border-top: 1px solid var(--border-color); padding-top: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                        <span style="font-size: 10px; font-weight: 800; color: var(--text-secondary); text-transform: uppercase;">Scheduled Once-Off Investments</span>
                        <button type="button" id="sim-add-onceoff" style="padding: 2px 8px; font-size: 10px; font-weight: 700; border-radius: 4px; background: rgba(168,85,247,0.16); border: 1px solid rgba(168,85,247,0.4); color: #c084fc; cursor: pointer;">+ Add Once-Off</button>
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 5px;">
                        ${(cfg.onceOffInjections || []).map((inj, idx) => `
                            <div style="display: flex; gap: 6px; align-items: center;">
                                <span style="font-size: 10px; color: var(--text-muted); width: 34px;">Yr</span>
                                <input type="number" class="sim-inj-yr" data-idx="${idx}" min="1" max="30" value="${inj.year}" style="width: 48px; padding: 4px; font-size: 11px; border-radius: 4px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary);">
                                <input type="number" class="sim-inj-amt" data-idx="${idx}" min="0" step="5000" value="${inj.amount}" style="flex: 1; padding: 4px 6px; font-size: 11px; border-radius: 4px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary);">
                                <button type="button" class="sim-inj-del" data-idx="${idx}" style="background: rgba(239,68,68,0.14); border: 1px solid rgba(239,68,68,0.3); color: #f87171; border-radius: 4px; padding: 3px 6px; font-size: 10px; cursor: pointer;">&times;</button>
                            </div>
                        `).join("") || `<span style="font-size:10px; color:var(--text-muted);">No once-off injections scheduled.</span>`}
                    </div>
                </div>

                <!-- 5. Editable ETF Allocations -->
                <div style="border-top: 1px solid var(--border-color); padding-top: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                        <span style="font-size: 10px; font-weight: 800; color: var(--text-secondary); text-transform: uppercase;">5. What-If ETF Allocations (${allocSum.toFixed(0)}%)</span>
                        <div style="display: flex; gap: 4px;">
                            <button type="button" id="sim-norm-alloc" style="padding: 2px 7px; font-size: 9.5px; font-weight: 700; border-radius: 4px; background: rgba(0,242,254,0.12); border: 1px solid rgba(0,242,254,0.3); color: var(--accent); cursor: pointer;">Normalize 100%</button>
                            <button type="button" id="sim-reset-alloc" style="padding: 2px 7px; font-size: 9.5px; font-weight: 700; border-radius: 4px; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-secondary); cursor: pointer;">Reset</button>
                        </div>
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 5px; max-height: 150px; overflow-y: auto;">
                        ${allocEntries.map(([tk, w]) => `
                            <div style="display: flex; align-items: center; gap: 6px;">
                                <span style="font-size: 11px; font-weight: 800; color: var(--accent); width: 64px;">${escapeHtml(tk)}</span>
                                <input type="number" class="sim-alloc-input" data-ticker="${escapeHtml(tk)}" min="0" max="100" step="1" value="${w}" style="width: 68px; padding: 4px 6px; font-size: 11px; border-radius: 4px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary);">
                                <span style="font-size: 10px; color: var(--text-muted); flex: 1;">%</span>
                                <button type="button" class="sim-alloc-del" data-ticker="${escapeHtml(tk)}" style="background: rgba(239,68,68,0.14); border: 1px solid rgba(239,68,68,0.3); color: #f87171; border-radius: 4px; padding: 2px 6px; font-size: 10px; cursor: pointer;">&times;</button>
                            </div>
                        `).join("")}
                    </div>
                    <div style="display: flex; gap: 6px; margin-top: 8px;">
                        <select id="sim-add-etf-select" style="flex: 1; padding: 5px 6px; font-size: 11px; border-radius: 5px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary);">
                            ${universe.slice(0, 60).map(u => `<option value="${escapeHtml(u.ticker)}">${escapeHtml(u.ticker)} — ${escapeHtml(u.name || u.ticker)}</option>`).join("")}
                        </select>
                        <button type="button" id="sim-add-etf-btn" style="padding: 5px 10px; font-size: 10.5px; font-weight: 700; border-radius: 5px; background: rgba(16,185,129,0.16); border: 1px solid rgba(16,185,129,0.4); color: #34d399; cursor: pointer;">+ Add ETF</button>
                    </div>
                </div>
            </div>

            <!-- Right: Simulation Outputs, Chart & Quant Engine Handoffs -->
            <div style="display: flex; flex-direction: column; gap: 12px;">
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(145px, 1fr)); gap: 8px;">
                    <div style="background: rgba(0,242,254,0.08); border: 1px solid rgba(0,242,254,0.3); border-radius: 8px; padding: 10px;">
                        <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">What-If Year ${cfg.horizonYears} Wealth</div>
                        <div style="font-size: 15px; font-weight: 800; color: var(--accent); margin-top: 3px;">${fmtZarCompact(s.terminalTotalWealth)}</div>
                        <div style="font-size: 10px; color: var(--text-secondary);">Contributed: ${fmtZarCompact(s.totalContributed)}</div>
                    </div>
                    <div style="background: rgba(16,185,129,0.08); border: 1px solid rgba(16,185,129,0.3); border-radius: 8px; padding: 10px;">
                        <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Edge vs Baseline</div>
                        <div style="font-size: 15px; font-weight: 800; color: ${s.wealthDeltaZar >= 0 ? '#34d399' : '#f87171'}; margin-top: 3px;">${s.wealthDeltaZar >= 0 ? '+' : ''}${fmtZarCompact(s.wealthDeltaZar)}</div>
                        <div style="font-size: 10px; color: var(--text-secondary);">${fmtPct(s.wealthDeltaPct)} vs baseline</div>
                    </div>
                    <div style="background: rgba(168,85,247,0.08); border: 1px solid rgba(168,85,247,0.3); border-radius: 8px; padding: 10px;">
                        <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Projected Dividends</div>
                        <div style="font-size: 15px; font-weight: 800; color: #c084fc; margin-top: 3px;">${fmtZarCompact(s.cumulativeDividends)}</div>
                        <div style="font-size: 10px; color: var(--text-secondary);">Yr ${cfg.horizonYears}: ${fmtZarCompact(s.annualDividendsAtHorizon)}/yr (${cfg.reinvestDistributions ? "DRIP" : "Withdrawn"})</div>
                    </div>
                    <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-radius: 8px; padding: 10px;">
                        <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Rebalancing &amp; TER</div>
                        <div style="font-size: 15px; font-weight: 800; color: var(--text-primary); margin-top: 3px;">${s.weightedTerPct.toFixed(2)}% TER</div>
                        <div style="font-size: 10px; color: var(--text-secondary);">Drift: ${s.endingMaxDriftPct}% (Base ${s.baselineEndingMaxDriftPct}%)</div>
                    </div>
                </div>

                <!-- Chart.js Trajectory -->
                <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 12px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                        <span style="font-size: 11px; font-weight: 800; color: var(--text-primary);">What-If Wealth Projection vs Baseline (${cfg.horizonYears}Y · Exp. Return ${s.weightedExpectedReturnPct}% p.a.)</span>
                        <div style="display: flex; gap: 6px;">
                            <button type="button" id="sim-handoff-backtester" style="padding: 4px 8px; font-size: 10px; font-weight: 700; border-radius: 5px; background: rgba(0,242,254,0.12); border: 1px solid rgba(0,242,254,0.3); color: var(--accent); cursor: pointer;">Run in Backtester &rarr;</button>
                            <button type="button" id="sim-handoff-optimizer" style="padding: 4px 8px; font-size: 10px; font-weight: 700; border-radius: 5px; background: rgba(245,158,11,0.12); border: 1px solid rgba(245,158,11,0.3); color: #f59e0b; cursor: pointer;">Optimise Weights &rarr;</button>
                        </div>
                    </div>
                    <div style="height: 230px; position: relative;">
                        <canvas id="adv-sim-chart"></canvas>
                    </div>
                </div>

                <!-- Milestones Table -->
                <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 12px; overflow-x: auto;">
                    <table class="etf-registry-table" style="width: 100%; border-collapse: collapse; font-size: 11px;">
                        <thead>
                            <tr>
                                <th>Horizon</th>
                                <th style="text-align:right;">Contributed</th>
                                <th style="text-align:right;">Baseline Wealth</th>
                                <th style="text-align:right;">What-If Wealth</th>
                                <th style="text-align:right;">What-If Delta</th>
                                <th style="text-align:right;">Annual Divs</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${result.milestones.map(m => `
                                <tr style="${m.year === cfg.horizonYears ? 'background: rgba(0,242,254,0.1); font-weight: 800;' : ''}">
                                    <td>Year ${m.year}${m.year === cfg.horizonYears ? ' ★' : ''}</td>
                                    <td style="text-align:right;">${fmtZarCompact(m.totalContributed)}</td>
                                    <td style="text-align:right; color: var(--text-secondary);">${fmtZarCompact(m.baselineTotalWealth)}</td>
                                    <td style="text-align:right; color: var(--accent); font-weight: 700;">${fmtZarCompact(m.whatIfTotalWealth)}</td>
                                    <td style="text-align:right; color: ${m.wealthDeltaZar >= 0 ? '#34d399' : '#f87171'}; font-weight: 700;">${m.wealthDeltaZar >= 0 ? '+' : ''}${fmtZarCompact(m.wealthDeltaZar)}</td>
                                    <td style="text-align:right; color: #c084fc;">${fmtZarCompact(m.annualDividends)}/yr</td>
                                </tr>
                            `).join("")}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    `;

    // Render Chart.js projection curve
    if (typeof Chart !== "undefined") {
        destroyChart("sim");
        const canvas = el.querySelector("#adv-sim-chart");
        if (canvas) {
            uiState.charts.sim = new Chart(canvas.getContext("2d"), {
                type: "line",
                data: {
                    labels: result.timeline.map(p => `Yr ${p.year}`),
                    datasets: [
                        {
                            label: "What-If Total Wealth",
                            data: result.timeline.map(p => p.totalWealth),
                            borderColor: "#00f2fe",
                            backgroundColor: "rgba(0, 242, 254, 0.14)",
                            fill: true,
                            tension: 0.3,
                            borderWidth: 2.5
                        },
                        {
                            label: "Baseline Path",
                            data: result.timeline.map(p => p.baselineTotalWealth),
                            borderColor: "#a855f7",
                            borderDash: [5, 4],
                            fill: false,
                            tension: 0.3,
                            borderWidth: 2
                        },
                        {
                            label: "Total Capital Contributed",
                            data: result.timeline.map(p => p.totalContributed),
                            borderColor: "#64748b",
                            borderDash: [3, 3],
                            fill: false,
                            tension: 0.1,
                            borderWidth: 1.5
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { labels: { color: "#cbd5e1", font: { size: 11 } } } },
                    scales: {
                        x: { ticks: { color: "#94a3b8", font: { size: 10 } }, grid: { color: "rgba(255,255,255,0.05)" } },
                        y: { ticks: { color: "#94a3b8", font: { size: 10 }, callback: v => fmtZarCompact(v) }, grid: { color: "rgba(255,255,255,0.06)" } }
                    }
                }
            });
        }
    }

    // Wire all interactive simulator inputs
    const rerender = () => renderSimulatorTab(el, ctx, perf, universe, targetAllocations);
    const bindNum = (sel, key) => {
        el.querySelector(sel)?.addEventListener("change", (e) => {
            cfg[key] = Math.max(0, Number(e.target.value) || 0);
            rerender();
        });
    };
    bindNum("#sim-lump-sum", "lumpSumToday");
    bindNum("#sim-monthly", "monthlyContribution");
    bindNum("#sim-boost", "extraMonthlyBoost");
    bindNum("#sim-stepup", "annualStepUpPct");
    el.querySelector("#sim-horizon")?.addEventListener("change", (e) => { cfg.horizonYears = Number(e.target.value) || 10; rerender(); });
    el.querySelector("#sim-drip")?.addEventListener("change", (e) => { cfg.reinvestDistributions = e.target.checked; rerender(); });
    el.querySelector("#sim-rebal")?.addEventListener("change", (e) => { cfg.rebalanceAnnually = e.target.checked; rerender(); });

    el.querySelector("#sim-add-onceoff")?.addEventListener("click", () => {
        cfg.onceOffInjections = [...(cfg.onceOffInjections || []), { year: Math.min(cfg.horizonYears, 5), month: 1, amount: 25000, label: "Once-Off Top-Up" }];
        rerender();
    });
    el.querySelectorAll(".sim-inj-yr").forEach(inp => inp.addEventListener("change", () => {
        const i = Number(inp.dataset.idx);
        if (cfg.onceOffInjections[i]) { cfg.onceOffInjections[i].year = Math.max(1, Number(inp.value) || 1); rerender(); }
    }));
    el.querySelectorAll(".sim-inj-amt").forEach(inp => inp.addEventListener("change", () => {
        const i = Number(inp.dataset.idx);
        if (cfg.onceOffInjections[i]) { cfg.onceOffInjections[i].amount = Math.max(0, Number(inp.value) || 0); rerender(); }
    }));
    el.querySelectorAll(".sim-inj-del").forEach(btn => btn.addEventListener("click", () => {
        cfg.onceOffInjections.splice(Number(btn.dataset.idx), 1);
        rerender();
    }));

    el.querySelectorAll(".sim-alloc-input").forEach(inp => inp.addEventListener("change", () => {
        cfg.allocations[inp.dataset.ticker] = Math.max(0, Number(inp.value) || 0);
        rerender();
    }));
    el.querySelectorAll(".sim-alloc-del").forEach(btn => btn.addEventListener("click", () => {
        if (Object.keys(cfg.allocations).length > 1) {
            delete cfg.allocations[btn.dataset.ticker];
            rerender();
        }
    }));
    el.querySelector("#sim-add-etf-btn")?.addEventListener("click", () => {
        const tk = el.querySelector("#sim-add-etf-select")?.value;
        if (tk && !cfg.allocations[tk]) { cfg.allocations[tk] = 10; rerender(); }
    });
    el.querySelector("#sim-norm-alloc")?.addEventListener("click", () => {
        const tot = Object.values(cfg.allocations).reduce((a, b) => a + (Number(b) || 0), 0);
        if (tot > 0) {
            Object.keys(cfg.allocations).forEach(k => { cfg.allocations[k] = Math.round((cfg.allocations[k] / tot) * 1000) / 10; });
            rerender();
        }
    });
    el.querySelector("#sim-reset-alloc")?.addEventListener("click", () => {
        cfg.allocations = { ...targetAllocations };
        rerender();
    });

    // Quant engine handoffs
    const handoffAlloc = () => {
        const tot = Object.values(cfg.allocations).reduce((a, b) => a + (Number(b) || 0), 0) || 100;
        const norm = {};
        Object.entries(cfg.allocations).forEach(([k, v]) => { if (v > 0) norm[k] = Math.round((v / tot) * 1000) / 10; });
        if (typeof ctx.onPushAllocationsToQuant === "function") ctx.onPushAllocationsToQuant(norm);
    };
    el.querySelector("#sim-handoff-backtester")?.addEventListener("click", () => {
        handoffAlloc();
        if (typeof window.activateTabAndPanel === "function") window.activateTabAndPanel("backtester");
    });
    el.querySelector("#sim-handoff-optimizer")?.addEventListener("click", () => {
        handoffAlloc();
        if (typeof window.activateTabAndPanel === "function") window.activateTabAndPanel("optimizer");
    });
}

// ─── TAB 3: BENCHMARKING (TOP 40, ALL SHARE, S&P 500, MSCI WORLD, BLENDED) ────
function renderBenchmarkTab(el, ctx, perf, universe) {
    const benchOptions = [
        ...Object.values(BENCHMARK_DEFINITIONS),
        { id: "custom_blend", name: "Custom Blended Benchmark", shortName: "Custom Blend" }
    ];
    const comp = comparePortfolioAgainstBenchmark({
        historySeries: perf.historySeries,
        benchmarkId: uiState.selectedBenchmark,
        customBlendWeights: uiState.customBlend,
        etfUniverse: universe
    });

    el.innerHTML = `
        <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px;">
            ${benchOptions.map(b => {
                const active = uiState.selectedBenchmark === b.id;
                return `<button type="button" class="adv-bench-btn" data-bid="${b.id}" style="padding: 6px 12px; border-radius: 7px; font-size: 11px; font-weight: 700; cursor: pointer; border: 1px solid ${active ? '#34d399' : 'var(--border-color)'}; background: ${active ? 'rgba(16,185,129,0.16)' : 'rgba(255,255,255,0.03)'}; color: ${active ? '#34d399' : 'var(--text-secondary)'};">
                    ${escapeHtml(b.shortName || b.name)}
                </button>`;
            }).join("")}
        </div>

        ${uiState.selectedBenchmark === "custom_blend" ? `
            <div style="background: rgba(16,185,129,0.07); border: 1px solid rgba(16,185,129,0.3); border-radius: 8px; padding: 10px 12px; margin-bottom: 14px; display: flex; gap: 14px; flex-wrap: wrap; align-items: center;">
                <span style="font-size: 10.5px; font-weight: 800; color: #34d399;">Custom Blend Weights:</span>
                ${Object.entries(uiState.customBlend).map(([tk, w]) => `
                    <label style="font-size: 11px; color: var(--text-secondary); display: inline-flex; align-items: center; gap: 5px;">
                        <strong>${tk}</strong>
                        <input type="number" class="adv-blend-w" data-tk="${tk}" min="0" max="100" value="${w}" style="width: 52px; padding: 3px 5px; font-size: 11px; border-radius: 4px; background: var(--bg-main); border: 1px solid var(--border-color); color: var(--text-primary);">%
                    </label>
                `).join("")}
            </div>
        ` : ""}

        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 14px;">
            <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-left: 3px solid #00f2fe; border-radius: 8px; padding: 10px;">
                <div style="font-size: 9.5px; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">Actual Portfolio (TWR)</div>
                <div style="font-size: 16px; font-weight: 800; color: var(--accent); margin-top: 3px;">${fmtPct(comp.portfolioReturnPct)}</div>
                <div style="font-size: 10px; color: var(--text-secondary);">Vol: ${comp.portfolioVolPct.toFixed(1)}% · Max DD: ${comp.portfolioMaxDrawdownPct.toFixed(1)}%</div>
            </div>
            <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-left: 3px solid #f59e0b; border-radius: 8px; padding: 10px;">
                <div style="font-size: 9.5px; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">${escapeHtml(comp.benchmarkName)}</div>
                <div style="font-size: 16px; font-weight: 800; color: #f59e0b; margin-top: 3px;">${fmtPct(comp.benchmarkReturnPct)}</div>
                <div style="font-size: 10px; color: var(--text-secondary);">Vol: ${comp.benchmarkVolPct.toFixed(1)}% · Max DD: ${comp.benchmarkMaxDrawdownPct.toFixed(1)}%</div>
            </div>
            <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-left: 3px solid ${comp.alphaPct >= 0 ? '#10b981' : '#ef4444'}; border-radius: 8px; padding: 10px;">
                <div style="font-size: 9.5px; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">Excess Return (Alpha)</div>
                <div style="font-size: 16px; font-weight: 800; color: ${comp.alphaPct >= 0 ? '#34d399' : '#f87171'}; margin-top: 3px;">${fmtPct(comp.alphaPct)}</div>
                <div style="font-size: 10px; color: var(--text-secondary);">${comp.alphaPct >= 0 ? "Outperforming benchmark" : "Trailing benchmark"}</div>
            </div>
            <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-left: 3px solid #a855f7; border-radius: 8px; padding: 10px;">
                <div style="font-size: 9.5px; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">Tracking Error &amp; IR</div>
                <div style="font-size: 16px; font-weight: 800; color: #c084fc; margin-top: 3px;">${comp.trackingErrorPct.toFixed(2)}% TE</div>
                <div style="font-size: 10px; color: var(--text-secondary);">Information Ratio: ${comp.informationRatio.toFixed(2)}</div>
            </div>
        </div>

        <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
            ${comp.series.length > 0 ? `
                <div style="font-size: 11px; font-weight: 800; color: var(--text-primary); margin-bottom: 8px;">Indexed Growth of R100 — Actual Portfolio vs ${escapeHtml(comp.benchmarkName)}</div>
                <div style="height: 240px; position: relative;"><canvas id="adv-bench-chart"></canvas></div>
            ` : `
                <div style="padding: 28px; text-align: center; color: var(--text-muted); font-size: 12px;">
                    Record transactions (or click <strong>Load Sample Multi-Year History</strong> on the Performance tab) to plot your actual portfolio curve against ${escapeHtml(comp.benchmarkName)}.
                </div>
            `}
        </div>
    `;

    el.querySelectorAll(".adv-bench-btn").forEach(btn => btn.addEventListener("click", () => {
        uiState.selectedBenchmark = btn.dataset.bid;
        renderBenchmarkTab(el, ctx, perf, universe);
    }));
    el.querySelectorAll(".adv-blend-w").forEach(inp => inp.addEventListener("change", () => {
        uiState.customBlend[inp.dataset.tk] = Math.max(0, Number(inp.value) || 0);
        renderBenchmarkTab(el, ctx, perf, universe);
    }));

    if (typeof Chart !== "undefined" && comp.series.length > 0) {
        destroyChart("bench");
        const canvas = el.querySelector("#adv-bench-chart");
        if (canvas) {
            uiState.charts.bench = new Chart(canvas.getContext("2d"), {
                type: "line",
                data: {
                    labels: comp.series.map(p => p.date),
                    datasets: [
                        {
                            label: "Actual Portfolio (Indexed to 100)",
                            data: comp.series.map(p => p.portfolioIndex),
                            borderColor: "#00f2fe",
                            backgroundColor: "rgba(0, 242, 254, 0.12)",
                            fill: true,
                            tension: 0.25,
                            borderWidth: 2.5
                        },
                        {
                            label: comp.benchmarkName,
                            data: comp.series.map(p => p.benchmarkIndex),
                            borderColor: "#f59e0b",
                            borderDash: [5, 4],
                            fill: false,
                            tension: 0.25,
                            borderWidth: 2
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { labels: { color: "#cbd5e1", font: { size: 11 } } } },
                    scales: {
                        x: { ticks: { color: "#94a3b8", maxTicksLimit: 10, font: { size: 10 } }, grid: { color: "rgba(255,255,255,0.05)" } },
                        y: { ticks: { color: "#94a3b8", font: { size: 10 } }, grid: { color: "rgba(255,255,255,0.06)" } }
                    }
                }
            });
        }
    }
}

// ─── TAB 4: HISTORICAL VALUATION & ACTUAL VS ORIGINAL STRATEGY ────────────────
function renderHistoryAndStrategyTab(el, ctx, perf, universe, targetAllocations) {
    const pts = perf.historySeries?.points || [];
    const strat = perf.strategyComparison || { hasStrategy: false, rows: [] };

    el.innerHTML = `
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 14px; margin-bottom: 14px;">
            <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 12px;">
                <div style="font-size: 11.5px; font-weight: 800; color: var(--text-primary); margin-bottom: 8px;">Historical Portfolio Valuation vs Net Capital Invested</div>
                ${pts.length > 0
                    ? `<div style="height: 220px; position: relative;"><canvas id="adv-history-chart"></canvas></div>`
                    : `<div style="padding: 28px; text-align: center; color: var(--text-muted); font-size: 11.5px;">No historical valuation points yet. Log or import transactions to generate your portfolio valuation history.</div>`}
            </div>
            <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 12px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                    <span style="font-size: 11.5px; font-weight: 800; color: var(--text-primary);">Actual Portfolio vs Original Strategy (Indexed 100)</span>
                    ${strat.strategyAlphaPct !== null ? `<span style="font-size: 10.5px; font-weight: 800; color: ${strat.strategyAlphaPct >= 0 ? '#34d399' : '#f87171'};">Execution Delta: ${fmtPct(strat.strategyAlphaPct)}</span>` : ""}
                </div>
                ${pts.length > 0 && strat.hasStrategy
                    ? `<div style="height: 220px; position: relative;"><canvas id="adv-strategy-chart"></canvas></div>`
                    : `<div style="padding: 28px; text-align: center; color: var(--text-muted); font-size: 11.5px;">Actual vs Original Strategy curve activates once transactions are logged.</div>`}
            </div>
        </div>

        <!-- Allocation Drift vs Original Strategy Table -->
        <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 12px; overflow-x: auto;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; flex-wrap: wrap; gap: 8px;">
                <div>
                    <h4 style="margin: 0; font-size: 12px; font-weight: 800; color: var(--text-primary);">Original Investment Strategy vs Actual Allocation Drift</h4>
                    <span style="font-size: 10.5px; color: var(--text-muted);">Total Portfolio Drift: <strong>${strat.totalAbsDriftPct ?? 0}%</strong> · Actual TWR: <strong>${fmtPct(strat.actualReturnPct)}</strong>${strat.strategyReturnPct !== null ? ` vs Original Strategy: <strong>${fmtPct(strat.strategyReturnPct)}</strong>` : ""}</span>
                </div>
            </div>
            <table class="etf-registry-table" style="width: 100%; border-collapse: collapse; font-size: 11px;">
                <thead>
                    <tr>
                        <th>ETF</th>
                        <th style="text-align:right;">Original Strategy %</th>
                        <th style="text-align:right;">Actual Weight %</th>
                        <th style="text-align:right;">Weight Drift</th>
                        <th style="text-align:right;">Rebalance Trade (ZAR)</th>
                        <th>Action</th>
                    </tr>
                </thead>
                <tbody>
                    ${(strat.rows || []).map(r => `
                        <tr>
                            <td style="font-weight: 800; color: var(--accent);">${escapeHtml(r.ticker)}</td>
                            <td style="text-align:right;">${r.targetPct.toFixed(1)}%</td>
                            <td style="text-align:right; font-weight: 700;">${r.actualPct.toFixed(1)}%</td>
                            <td style="text-align:right; color: ${Math.abs(r.driftPct) < 2 ? '#34d399' : '#f59e0b'}; font-weight: 700;">${fmtPct(r.driftPct)}</td>
                            <td style="text-align:right; color: ${r.rebalanceZar >= 0 ? '#34d399' : '#f87171'}; font-weight: 700;">${r.rebalanceZar >= 0 ? '+' : ''}${fmtZar(r.rebalanceZar)}</td>
                            <td><span style="font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px; background: ${r.action === 'On Target' ? 'rgba(16,185,129,0.14)' : 'rgba(245,158,11,0.14)'}; color: ${r.action === 'On Target' ? '#34d399' : '#f59e0b'};">${r.action}</span></td>
                        </tr>
                    `).join("")}
                </tbody>
            </table>
        </div>
    `;

    if (typeof Chart !== "undefined" && pts.length > 0) {
        destroyChart("history");
        const c1 = el.querySelector("#adv-history-chart");
        if (c1) {
            uiState.charts.history = new Chart(c1.getContext("2d"), {
                type: "line",
                data: {
                    labels: pts.map(p => p.date),
                    datasets: [
                        { label: "Total Portfolio Value (ZAR)", data: pts.map(p => p.totalValue), borderColor: "#10b981", backgroundColor: "rgba(16,185,129,0.14)", fill: true, tension: 0.25, borderWidth: 2.5 },
                        { label: "Net Invested Capital (ZAR)", data: pts.map(p => p.netContributed), borderColor: "#94a3b8", borderDash: [4, 4], fill: false, tension: 0.1, borderWidth: 1.8 }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { labels: { color: "#cbd5e1", font: { size: 10.5 } } } },
                    scales: {
                        x: { ticks: { color: "#94a3b8", maxTicksLimit: 8, font: { size: 10 } }, grid: { color: "rgba(255,255,255,0.05)" } },
                        y: { ticks: { color: "#94a3b8", font: { size: 10 }, callback: v => fmtZarCompact(v) }, grid: { color: "rgba(255,255,255,0.06)" } }
                    }
                }
            });
        }

        destroyChart("strategy");
        const c2 = el.querySelector("#adv-strategy-chart");
        if (c2 && strat.hasStrategy) {
            uiState.charts.strategy = new Chart(c2.getContext("2d"), {
                type: "line",
                data: {
                    labels: pts.map(p => p.date),
                    datasets: [
                        { label: "Actual Executed Portfolio", data: pts.map(p => p.twrIndex), borderColor: "#00f2fe", fill: false, tension: 0.25, borderWidth: 2.5 },
                        { label: "Original Target Strategy", data: pts.map(p => p.strategyIndex), borderColor: "#c084fc", borderDash: [5, 4], fill: false, tension: 0.25, borderWidth: 2 }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { labels: { color: "#cbd5e1", font: { size: 10.5 } } } },
                    scales: {
                        x: { ticks: { color: "#94a3b8", maxTicksLimit: 8, font: { size: 10 } }, grid: { color: "rgba(255,255,255,0.05)" } },
                        y: { ticks: { color: "#94a3b8", font: { size: 10 } }, grid: { color: "rgba(255,255,255,0.06)" } }
                    }
                }
            });
        }
    }
}

// ─── TAB 5: CSV & EXCEL (.XLSX / .XLS) IMPORT WITH TEMPLATES & VALIDATION ─────
function renderImportTab(el, ctx, activeTxs, activeCash, universe) {
    const prev = uiState.importPreview;

    el.innerHTML = `
        <div style="display: grid; grid-template-columns: minmax(260px, 1fr) minmax(360px, 1.8fr); gap: 14px; align-items: start;">
            <!-- Left: Templates & Upload Control -->
            <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px; display: flex; flex-direction: column; gap: 12px;">
                <div>
                    <h4 style="margin: 0 0 4px; font-size: 12px; font-weight: 800; color: var(--accent); text-transform: uppercase;">1. Download Import Templates</h4>
                    <p style="margin: 0; font-size: 11px; color: var(--text-muted); line-height: 1.45;">
                        Use our pre-formatted CSV or Excel template containing BUY, SELL, DIVIDEND, DRIP, DEPOSIT, WITHDRAW, Brokerage Fees &amp; Other Costs columns.
                    </p>
                </div>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    <button type="button" id="adv-dl-csv-tpl" style="flex: 1; padding: 8px 10px; border-radius: 7px; font-size: 11px; font-weight: 700; cursor: pointer; background: rgba(16,185,129,0.14); border: 1px solid rgba(16,185,129,0.4); color: #34d399;">
                        Download CSV Template
                    </button>
                    <button type="button" id="adv-dl-xls-tpl" style="flex: 1; padding: 8px 10px; border-radius: 7px; font-size: 11px; font-weight: 700; cursor: pointer; background: rgba(56,189,248,0.14); border: 1px solid rgba(56,189,248,0.4); color: #38bdf8;">
                        Download Excel Template
                    </button>
                </div>

                <div style="border-top: 1px solid var(--border-color); padding-top: 12px;">
                    <h4 style="margin: 0 0 6px; font-size: 12px; font-weight: 800; color: var(--text-primary); text-transform: uppercase;">2. Upload Historical Transactions</h4>
                    <label for="adv-import-file" style="display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; border: 1.5px dashed rgba(0,242,254,0.4); border-radius: 8px; padding: 20px 12px; background: rgba(0,242,254,0.04); cursor: pointer; text-align: center;">
                        <i data-lucide="upload-cloud" style="width: 24px; height: 24px; color: var(--accent);"></i>
                        <span style="font-size: 11.5px; font-weight: 700; color: var(--text-primary);">Choose CSV or Excel (.xlsx / .xls) file</span>
                        <span style="font-size: 10px; color: var(--text-muted);">Every row is validated before committing to your ledger</span>
                        <input type="file" id="adv-import-file" accept=".csv,.tsv,.xls,.xlsx,.xml" style="display: none;">
                    </label>
                    <button type="button" id="adv-import-sample-test" style="margin-top: 8px; width: 100%; padding: 6px 10px; border-radius: 6px; font-size: 10.5px; font-weight: 700; cursor: pointer; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-secondary);">
                        Preview Built-In Template Data
                    </button>
                </div>
            </div>

            <!-- Right: Validation Preview & Commit -->
            <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 10px;">
                    <div>
                        <h4 style="margin: 0; font-size: 12px; font-weight: 800; color: var(--text-primary); text-transform: uppercase;">
                            3. Pre-Commit Validation Preview ${uiState.importFileName ? `— ${escapeHtml(uiState.importFileName)}` : ""}
                        </h4>
                    </div>
                    ${prev && prev.rows.length > 0 ? `
                        <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
                            <span style="font-size: 10px; font-weight: 800; color: #34d399; background: rgba(16,185,129,0.14); padding: 2px 7px; border-radius: 999px;">${prev.summary.valid} Valid</span>
                            <span style="font-size: 10px; font-weight: 800; color: #f59e0b; background: rgba(245,158,11,0.14); padding: 2px 7px; border-radius: 999px;">${prev.summary.warnings} Warnings</span>
                            <span style="font-size: 10px; font-weight: 800; color: #f87171; background: rgba(239,68,68,0.14); padding: 2px 7px; border-radius: 999px;">${prev.summary.errors} Errors</span>
                            <button type="button" id="adv-commit-import-btn" style="padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 800; border: none; cursor: pointer; background: linear-gradient(135deg, #10b981, #059669); color: #fff;">
                                Commit Selected (${prev.rows.filter(r => r.selected).length})
                            </button>
                        </div>
                    ` : ""}
                </div>

                ${!prev ? `
                    <div style="padding: 32px 16px; text-align: center; color: var(--text-muted); font-size: 11.5px;">
                        Upload a <code>.csv</code>, <code>.xls</code>, or <code>.xlsx</code> statement (or click <strong>Preview Built-In Template Data</strong>) to validate dates, JSE tickers, fees, other costs, and duplicate entries before committing.
                    </div>
                ` : prev.fatalError ? `
                    <div style="padding: 14px; border-radius: 8px; background: rgba(239,68,68,0.12); border: 1px solid rgba(239,68,68,0.35); color: #f87171; font-size: 11.5px;">
                        ${escapeHtml(prev.fatalError)}
                    </div>
                ` : `
                    <div style="max-height: 280px; overflow: auto;">
                        <table class="etf-registry-table" style="width: 100%; border-collapse: collapse; font-size: 10.5px;">
                            <thead>
                                <tr>
                                    <th>Sel</th>
                                    <th>Row</th>
                                    <th>Date</th>
                                    <th>Type</th>
                                    <th>Ticker</th>
                                    <th style="text-align:right;">Qty</th>
                                    <th style="text-align:right;">Price/Amt</th>
                                    <th style="text-align:right;">Fees+Other</th>
                                    <th>Validation Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${prev.rows.map((r, idx) => {
                                    const badgeColor = r.status === "valid" ? "#34d399" : (r.status === "warning" ? "#f59e0b" : "#f87171");
                                    const msgs = [...r.errors, ...r.warnings].join("; ") || "Ready to commit";
                                    return `<tr>
                                        <td><input type="checkbox" class="adv-imp-chk" data-idx="${idx}" ${r.selected ? "checked" : ""} ${r.status === "error" ? "disabled" : ""}></td>
                                        <td>#${r.rowNumber}</td>
                                        <td>${escapeHtml(r.record.date || "-")}</td>
                                        <td><strong>${escapeHtml(r.record.type)}</strong></td>
                                        <td>${escapeHtml(r.record.ticker || "-")}</td>
                                        <td style="text-align:right;">${r.record.quantity || "-"}</td>
                                        <td style="text-align:right;">${r.record.price > 0 ? fmtZar(r.record.price) : fmtZar(r.record.amount)}</td>
                                        <td style="text-align:right;">${fmtZar(r.record.brokerage_fees + r.record.other_costs)}</td>
                                        <td style="color: ${badgeColor}; font-weight: 600;">${escapeHtml(msgs)}</td>
                                    </tr>`;
                                }).join("")}
                            </tbody>
                        </table>
                    </div>
                `}
                <div id="adv-import-status" style="margin-top: 8px; font-size: 11px; color: #34d399; display: none;"></div>
            </div>
        </div>
    `;

    el.querySelector("#adv-dl-csv-tpl")?.addEventListener("click", () => {
        downloadBlob(generateCsvImportTemplate(), "JSE_ETF_Transactions_Template.csv", "text/csv;charset=utf-8");
    });
    el.querySelector("#adv-dl-xls-tpl")?.addEventListener("click", () => {
        downloadBlob(generateExcelImportTemplate(), "JSE_ETF_Transactions_Template.xls", "application/vnd.ms-excel");
    });

    const handleParsed = (parsed, name) => {
        uiState.importPreview = parsed;
        uiState.importFileName = name;
        renderImportTab(el, ctx, activeTxs, activeCash, universe);
    };

    el.querySelector("#adv-import-sample-test")?.addEventListener("click", async () => {
        const res = await parseAndValidateImportFile({
            fileName: "JSE_ETF_Transactions_Template.csv",
            text: generateCsvImportTemplate(),
            existingTransactions: activeTxs,
            existingCashLedger: activeCash,
            etfUniverse: universe
        });
        handleParsed(res, "JSE_ETF_Transactions_Template.csv");
    });

    el.querySelector("#adv-import-file")?.addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const isBinary = file.name.toLowerCase().endsWith(".xlsx");
            const payload = isBinary
                ? { fileName: file.name, arrayBuffer: await file.arrayBuffer() }
                : { fileName: file.name, text: await file.text() };
            const res = await parseAndValidateImportFile({
                ...payload,
                existingTransactions: activeTxs,
                existingCashLedger: activeCash,
                etfUniverse: universe
            });
            handleParsed(res, file.name);
        } catch (err) {
            handleParsed({ rows: [], summary: { total: 0, valid: 0, warnings: 0, errors: 1, duplicates: 0 }, fatalError: err.message }, file.name);
        }
    });

    el.querySelectorAll(".adv-imp-chk").forEach(chk => chk.addEventListener("change", () => {
        const i = Number(chk.dataset.idx);
        if (uiState.importPreview?.rows[i]) {
            uiState.importPreview.rows[i].selected = chk.checked;
            const btn = el.querySelector("#adv-commit-import-btn");
            if (btn) btn.textContent = `Commit Selected (${uiState.importPreview.rows.filter(r => r.selected).length})`;
        }
    }));

    el.querySelector("#adv-commit-import-btn")?.addEventListener("click", async () => {
        const selected = (uiState.importPreview?.rows || []).filter(r => r.selected && r.status !== "error").map(r => r.record);
        if (selected.length === 0) return;
        if (typeof ctx.onCommitTransactions === "function") {
            await ctx.onCommitTransactions(selected);
            uiState.importPreview = null;
            uiState.importFileName = "";
            uiState.activeTab = "performance";
        }
    });
}

// ─── TAB 6: SECURITY & PRIVATE ACCESS CONTROLS (PROMPT 09 §9) ─────────────────
function renderSecurityTab(el, ctx, perf, isAuthenticated, userEmail) {
    el.innerHTML = `
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; margin-bottom: 14px;">
            <div style="background: rgba(16,185,129,0.08); border: 1px solid rgba(16,185,129,0.3); border-radius: 10px; padding: 14px;">
                <div style="font-size: 11px; font-weight: 800; color: #34d399; text-transform: uppercase; margin-bottom: 6px;">1. Authentication &amp; Row-Level Isolation</div>
                <p style="margin: 0 0 8px; font-size: 11.5px; color: var(--text-secondary); line-height: 1.5;">
                    Status: <strong>${isAuthenticated ? `Signed in as ${escapeHtml(userEmail)}` : "Guest Local Session (Sign in for Private Cloud Sync)"}</strong>
                </p>
                <p style="margin: 0; font-size: 10.5px; color: var(--text-muted); line-height: 1.45;">
                    All <code>/api/tracker/*</code> and <code>/api/user/*</code> endpoints verify Supabase Bearer JWT tokens server-side and enforce strict <code>user_id</code> row-level scoping to prevent cross-account access (IDOR).
                </p>
            </div>
            <div style="background: rgba(0,242,254,0.06); border: 1px solid rgba(0,242,254,0.28); border-radius: 10px; padding: 14px;">
                <div style="font-size: 11px; font-weight: 800; color: var(--accent); text-transform: uppercase; margin-bottom: 6px;">2. End-to-End AES-256-GCM Storage Encryption</div>
                <p style="margin: 0 0 8px; font-size: 11.5px; color: var(--text-secondary); line-height: 1.5;">
                    Cloud Vault: <strong>AES-256-GCM + Per-User AAD</strong><br>
                    Browser Local Vault: <strong>Web Crypto AES-256-GCM (IndexedDB Non-Extractable Key)</strong>
                </p>
                <p style="margin: 0; font-size: 10.5px; color: var(--text-muted); line-height: 1.45;">
                    Portfolio names, target strategies, transactions, brokerage fees, other costs, cash ledgers, and valuation snapshots are encrypted at rest.
                </p>
            </div>
            <div style="background: rgba(168,85,247,0.07); border: 1px solid rgba(168,85,247,0.3); border-radius: 10px; padding: 14px; display: flex; flex-direction: column; justify-content: space-between; gap: 10px;">
                <div>
                    <div style="font-size: 11px; font-weight: 800; color: #c084fc; text-transform: uppercase; margin-bottom: 6px;">3. Access Controls &amp; Private Backup</div>
                    <p style="margin: 0; font-size: 11px; color: var(--text-muted); line-height: 1.45;">
                        Active Portfolio Events: <strong>${perf.eventsCount}</strong> · Holdings: <strong>${perf.holdings.length}</strong> · Scope ID: <code>${escapeHtml(getScopedUserId().slice(0, 14))}</code>
                    </p>
                </div>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    ${!isAuthenticated ? `<button type="button" id="adv-sec-signin" style="padding: 7px 12px; border-radius: 6px; font-size: 11px; font-weight: 800; border: none; cursor: pointer; background: var(--accent); color: #000;">Sign In for Private Cloud</button>` : ""}
                    <button type="button" id="adv-sec-backup" style="padding: 7px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-primary);">Export Private JSON Snapshot</button>
                </div>
            </div>
        </div>
    `;

    el.querySelector("#adv-sec-signin")?.addEventListener("click", () => {
        if (typeof window.openAuthModal === "function") window.openAuthModal("login");
    });
    el.querySelector("#adv-sec-backup")?.addEventListener("click", () => {
        const payload = {
            exportedAt: new Date().toISOString(),
            portfolioId: ctx.activePortfolioId,
            performance: {
                marketValue: perf.marketValue,
                costBasis: perf.costBasis,
                realizedGain: perf.realizedGain,
                unrealizedGain: perf.unrealizedGain,
                totalReturnPct: perf.totalReturnPct,
                twrPct: perf.twrPct,
                xirrPct: perf.xirrPct,
                cagrPct: perf.cagrPct,
                dividendIncome: perf.dividendIncome,
                portfolioTerPct: perf.portfolioTerPct
            },
            holdings: perf.holdings
        };
        downloadBlob(JSON.stringify(payload, null, 2), `JSE_Private_Portfolio_${ctx.activePortfolioId}_${new Date().toISOString().slice(0, 10)}.json`, "application/json");
    });
}

// ─── MULTI-PORTFOLIO CREATION MODAL (PROMPT 09 §1) ────────────────────────────
function openCreatePortfolioModal(ctx, universe) {
    document.getElementById("adv-create-portfolio-modal")?.remove();
    let selectedTpl = "retirement";
    let customAlloc = { ...PORTFOLIO_TEMPLATES.retirement.targetAllocations };

    const modal = document.createElement("div");
    modal.id = "adv-create-portfolio-modal";
    modal.style.cssText = "position:fixed; inset:0; background:rgba(4,8,18,0.82); backdrop-filter:blur(6px); z-index:9999; display:flex; align-items:center; justify-content:center; padding:16px;";

    const renderInner = () => {
        const tpl = PORTFOLIO_TEMPLATES[selectedTpl];
        const sumW = Object.values(customAlloc).reduce((s, v) => s + (Number(v) || 0), 0);
        modal.innerHTML = `
            <div class="glass-box" style="width:100%; max-width:620px; max-height:90vh; overflow-y:auto; background:#0d1424; border:1px solid rgba(0,242,254,0.35); border-radius:14px; padding:20px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; border-bottom:1px solid var(--border-color); padding-bottom:10px;">
                    <div>
                        <h3 style="margin:0; font-size:15px; font-weight:800; color:var(--text-primary);">Create New Investment Portfolio</h3>
                        <span style="font-size:11px; color:var(--text-muted);">Choose a goal template and set your original target strategy weights.</span>
                    </div>
                    <button type="button" id="adv-modal-close" style="background:transparent; border:none; color:var(--text-muted); font-size:20px; cursor:pointer;">&times;</button>
                </div>

                <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(165px, 1fr)); gap:8px; margin-bottom:14px;">
                    ${Object.values(PORTFOLIO_TEMPLATES).map(t => {
                        const on = t.id === selectedTpl;
                        return `<button type="button" class="adv-tpl-card" data-tpl="${t.id}" style="text-align:left; padding:10px; border-radius:8px; cursor:pointer; border:1px solid ${on ? t.color : 'var(--border-color)'}; background:${on ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.02)'};">
                            <div style="font-size:11.5px; font-weight:800; color:${t.color};">${escapeHtml(t.label)}</div>
                            <div style="font-size:9.5px; color:var(--text-muted); margin-top:2px;">${escapeHtml(t.riskProfile)}</div>
                        </button>`;
                    }).join("")}
                </div>

                <form id="adv-create-port-form" style="display:flex; flex-direction:column; gap:12px;">
                    <div style="display:grid; grid-template-columns: 1.5fr 1fr; gap:10px;">
                        <div>
                            <label style="font-size:10.5px; font-weight:700; color:var(--text-secondary); display:block; margin-bottom:3px;">Portfolio Name</label>
                            <input type="text" id="adv-new-port-name" value="${escapeHtml(tpl.label)}" required style="width:100%; padding:8px; font-size:12px; border-radius:6px; background:var(--bg-main); border:1px solid var(--border-color); color:var(--text-primary); box-sizing:border-box;">
                        </div>
                        <div>
                            <label style="font-size:10.5px; font-weight:700; color:var(--text-secondary); display:block; margin-bottom:3px;">Target Monthly Contrib (R)</label>
                            <input type="number" id="adv-new-port-monthly" min="0" step="250" value="${tpl.defaultMonthlyZar}" style="width:100%; padding:8px; font-size:12px; border-radius:6px; background:var(--bg-main); border:1px solid var(--border-color); color:var(--text-primary); box-sizing:border-box;">
                        </div>
                    </div>

                    <div style="background:rgba(0,0,0,0.22); border:1px solid var(--border-color); border-radius:8px; padding:10px;">
                        <div style="display:flex; justify-content:space-between; font-size:10.5px; font-weight:700; color:var(--text-secondary); margin-bottom:6px;">
                            <span>Original Target Strategy Allocations (for Strategy vs Actual tracking)</span>
                            <span style="color:${Math.abs(sumW - 100) < 0.5 ? '#34d399' : '#f59e0b'};">Total: ${sumW.toFixed(0)}%</span>
                        </div>
                        <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap:6px;">
                            ${Object.entries(customAlloc).map(([tk, w]) => `
                                <div style="display:flex; align-items:center; gap:5px; background:rgba(255,255,255,0.03); padding:5px 7px; border-radius:6px;">
                                    <span style="font-size:11px; font-weight:800; color:var(--accent); flex:1;">${escapeHtml(tk)}</span>
                                    <input type="number" class="adv-new-alloc" data-tk="${escapeHtml(tk)}" min="0" max="100" value="${w}" style="width:50px; padding:3px 4px; font-size:11px; border-radius:4px; background:var(--bg-main); border:1px solid var(--border-color); color:var(--text-primary);">%
                                </div>
                            `).join("")}
                        </div>
                    </div>

                    <div style="display:flex; justify-content:flex-end; gap:8px; padding-top:6px;">
                        <button type="button" id="adv-modal-cancel" style="padding:8px 14px; border-radius:7px; font-size:11.5px; font-weight:700; background:rgba(255,255,255,0.06); border:1px solid var(--border-color); color:var(--text-secondary); cursor:pointer;">Cancel</button>
                        <button type="submit" style="padding:8px 18px; border-radius:7px; font-size:11.5px; font-weight:800; border:none; background:linear-gradient(135deg,#00f2fe,#4facfe); color:#000; cursor:pointer;">Create Private Portfolio</button>
                    </div>
                </form>
            </div>
        `;

        modal.querySelector("#adv-modal-close")?.addEventListener("click", () => modal.remove());
        modal.querySelector("#adv-modal-cancel")?.addEventListener("click", () => modal.remove());
        modal.querySelectorAll(".adv-tpl-card").forEach(card => card.addEventListener("click", () => {
            selectedTpl = card.dataset.tpl;
            customAlloc = { ...PORTFOLIO_TEMPLATES[selectedTpl].targetAllocations };
            renderInner();
        }));
        modal.querySelectorAll(".adv-new-alloc").forEach(inp => inp.addEventListener("change", () => {
            customAlloc[inp.dataset.tk] = Math.max(0, Number(inp.value) || 0);
            renderInner();
        }));
        modal.querySelector("#adv-create-port-form")?.addEventListener("submit", async (e) => {
            e.preventDefault();
            const name = modal.querySelector("#adv-new-port-name").value.trim() || tpl.label;
            const monthly = Number(modal.querySelector("#adv-new-port-monthly").value || 0);
            const tot = Object.values(customAlloc).reduce((a, b) => a + (Number(b) || 0), 0) || 100;
            const normAlloc = {};
            Object.entries(customAlloc).forEach(([k, v]) => {
                if (Number(v) > 0) normAlloc[k] = Math.round((Number(v) / tot) * 1000) / 10;
            });

            const pid = `pt_${selectedTpl}_${Date.now()}`;
            const newPortfolio = {
                id: pid,
                portfolio_id: pid,
                name,
                portfolio_name: name,
                category: tpl.category,
                description: tpl.description,
                is_tfsa: Boolean(tpl.isTfsa),
                account_type: tpl.isTfsa ? "TFSA" : "STANDARD",
                allocations: normAlloc,
                created_at: new Date().toISOString()
            };

            const metaMap = readPortfolioMetaMap();
            metaMap[pid] = {
                category: tpl.category,
                templateId: selectedTpl,
                defaultMonthlyZar: monthly,
                defaultBenchmark: tpl.defaultBenchmark,
                targetAllocations: normAlloc,
                createdAt: newPortfolio.created_at
            };
            writePortfolioMetaMap(metaMap);

            if (typeof ctx.onCreatePortfolio === "function") {
                await ctx.onCreatePortfolio(newPortfolio);
            }
            modal.remove();
        });
    };

    renderInner();
    document.body.appendChild(modal);
}
