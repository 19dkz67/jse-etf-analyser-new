/**
 * js/modules/jseAiMacroOverview.js
 * Sourced from sibling project `jse ai agents` (MarketOverviewView.tsx + MacroDashboardView.tsx).
 *
 * Renders inside Currencies & Indexes (#currencies-market-overview-container):
 *   1. JSE-AI Market Overview & Breadth (Benchmarks, Cross-Asset FX/Commodities/SA10Y, Breadth Bar, Top 10 Leaderboards)
 *   2. JSE-AI South African Macroeconomic & Infrastructure Intelligence (SA Macro KPIs, Global/China Context,
 *      Eskom/Transnet/Two-Pot Tracker, Interactive JSE Macro Shock Simulator, SARB MPC Trajectory, SA Macro Calendar,
 *      JSE Sector Impact Matrix)
 *
 * Intentionally excludes the Analytical Market Regime Model per user preference.
 */

import { escapeHtml } from "../core/utils.js";

const LEADER_TABS = [
    { key: "top_gainers", label: "Top 10 Gainers" },
    { key: "top_losers", label: "Top 10 Losers" },
    { key: "highest_volume", label: "Highest Turnover" },
    { key: "unusual_volume", label: "Unusual Volume" },
    { key: "momentum_leaders", label: "Momentum Leaders" },
    { key: "strongest_rs", label: "Strongest RS" },
    { key: "weakest_rs", label: "Weakest RS" }
];

const jseAiState = {
    activeSection: "overview", // "overview" | "macro"
    activeBoard: "top_gainers",
    overviewData: null,
    macroData: null,
    shockResult: null,
    usdZarShock: 0.0,
    repoBps: -25,
    goldPct: 5.0,
    loadingOverview: false,
    loadingMacro: false,
    shockTimer: null
};

function fmtSigned(val, decimals = 2) {
    const n = Number(val);
    if (!Number.isFinite(n)) return "N/A";
    return `${n >= 0 ? "+" : ""}${n.toFixed(decimals)}%`;
}

function fmtNum(val, decimals = 1) {
    const n = Number(val);
    if (!Number.isFinite(n)) return "N/A";
    return n.toLocaleString("en-ZA", { maximumFractionDigits: decimals });
}

function colorForSign(val) {
    return Number(val) >= 0 ? "#2ec282" : "#e55661";
}

async function fetchJseAiOverview(refresh = false) {
    jseAiState.loadingOverview = true;
    renderJseAiContainer();
    try {
        const res = await fetch(`/api/jse-ai/market-overview${refresh ? "?refresh=true" : ""}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        jseAiState.overviewData = await res.json();
    } catch (e) {
        console.warn("[jse-ai-overview] Fetch failed:", e.message);
    } finally {
        jseAiState.loadingOverview = false;
        renderJseAiContainer();
    }
}

async function fetchJseAiMacro(refreshLive = false) {
    jseAiState.loadingMacro = true;
    renderJseAiContainer();
    try {
        const res = await fetch(`/api/jse-ai/macro/dashboard${refreshLive ? "?refresh_live=true" : ""}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        jseAiState.macroData = await res.json();
        await runJseAiShockSimulation(jseAiState.usdZarShock, jseAiState.repoBps, jseAiState.goldPct);
    } catch (e) {
        console.warn("[jse-ai-macro] Fetch failed:", e.message);
    } finally {
        jseAiState.loadingMacro = false;
        renderJseAiContainer();
    }
}

async function runJseAiShockSimulation(zar, bps, gold) {
    try {
        const baseUsdZar = Number(jseAiState.macroData?.currencies?.usd_zar || 18.25);
        const res = await fetch("/api/jse-ai/macro/simulate-shock", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                usd_zar_shock: zar,
                repo_rate_bps: bps,
                gold_pct: gold,
                base_usdzar: baseUsdZar
            })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        jseAiState.shockResult = await res.json();
        updateShockOutputDomOnly();
    } catch (e) {
        console.warn("[jse-ai-macro] Shock simulation failed:", e.message);
    }
}

function scheduleShockSimulation(zar, bps, gold) {
    jseAiState.usdZarShock = zar;
    jseAiState.repoBps = bps;
    jseAiState.goldPct = gold;
    if (jseAiState.shockTimer) clearTimeout(jseAiState.shockTimer);
    jseAiState.shockTimer = setTimeout(() => {
        runJseAiShockSimulation(zar, bps, gold);
    }, 180);
}

function renderShockResultInnerHtml() {
    const shockResult = jseAiState.shockResult;
    if (!shockResult) {
        return `<div style="font-size: 11px; color: var(--text-muted); padding: 8px 0;">Adjust sliders to simulate JSE sector sensitivities...</div>`;
    }
    const cards = (shockResult.sector_sensitivities || []).map(s => {
        const isPos = Number(s.est_impact_pct) >= 0;
        const barWidth = Math.min(100, Math.abs(Number(s.est_impact_pct) || 0) * 4);
        const color = isPos ? "#2ec282" : "#e55661";
        return `
            <div style="padding: 12px; border-radius: 10px; background: rgba(0,0,0,0.32); border: 1px solid var(--border-color); display: flex; flex-direction: column; gap: 6px;">
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                    <span style="font-weight: 700; font-size: 12px; color: var(--text-primary);">${escapeHtml(s.sector)}</span>
                    <span style="font-weight: 800; font-size: 12.5px; font-family: monospace; color: ${color};">${isPos ? "+" : ""}${Number(s.est_impact_pct).toFixed(2)}%</span>
                </div>
                <div style="width: 100%; height: 6px; border-radius: 99px; background: rgba(255,255,255,0.06); overflow: hidden;">
                    <div style="height: 100%; width: ${barWidth}%; background: ${color}; border-radius: 99px;"></div>
                </div>
                <div style="font-size: 10px; font-family: monospace; color: var(--accent);">${escapeHtml((s.representative_tickers || []).join(", "))}</div>
                <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.4;">${escapeHtml(s.driver)}</div>
            </div>
        `;
    }).join("");

    return `
        <div style="padding: 11px 14px; border-radius: 10px; background: rgba(212, 168, 75,0.08); border: 1px solid rgba(212, 168, 75,0.28); font-size: 12px; color: var(--text-primary); line-height: 1.5;">
            ${escapeHtml(shockResult.tactical_takeaway || "")}
        </div>
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px;">
            ${cards}
        </div>
    `;
}

function updateShockOutputDomOnly() {
    const out = document.getElementById("jse-ai-shock-output");
    if (out) out.innerHTML = renderShockResultInnerHtml();
}

function renderMarketOverviewSectionHtml() {
    const data = jseAiState.overviewData;
    if (!data) {
        return `
            <div class="glass-box" style="padding: 28px; text-align: center; color: var(--text-muted); font-size: 12px; border-radius: 14px;">
                Loading JSE-AI Market Overview, FTSE/JSE benchmarks, breadth diagnostics, and Top 10 leaderboards...
            </div>
        `;
    }

    const benchmarks = data.benchmarks || [];
    const crossQuotes = data.cross_asset_quotes || [];
    const breadth = data.breadth || {};
    const leaders = data.leaders || {};
    const activeRows = leaders[jseAiState.activeBoard] || [];

    const totalBreadth = Math.max((breadth.advancers || 0) + (breadth.decliners || 0) + (breadth.unchanged || 0), 1);
    const advPct = ((breadth.advancers || 0) / totalBreadth) * 100;
    const decPct = ((breadth.decliners || 0) / totalBreadth) * 100;

    const benchmarkCards = benchmarks.map(bm => {
        const isUp = Number(bm.day_change_pct) >= 0;
        const cDay = colorForSign(bm.day_change_pct);
        const c1m = colorForSign(bm.monthly_change_pct);
        const c1w = colorForSign(bm.weekly_change_pct);
        const cYtd = colorForSign(bm.ytd_change_pct);
        return `
            <div style="background: rgba(15,23,42,0.72); border: 1px solid var(--border-color); border-radius: 12px; padding: 14px; display: flex; flex-direction: column; gap: 6px; transition: border-color 0.2s ease;"
                 title="${escapeHtml(bm.methodology || bm.name)}">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <span style="font-size: 10px; font-weight: 800; letter-spacing: 0.5px; color: var(--text-muted); text-transform: uppercase;">${escapeHtml(bm.code)} · ${Number(bm.constituents || 0)} funds</span>
                    <span style="font-size: 11px; font-weight: 800; color: ${cDay}; font-family: monospace;">${isUp ? "↗" : "↘"} ${fmtSigned(bm.day_change_pct)}</span>
                </div>
                <div style="font-size: 12.5px; font-weight: 700; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${escapeHtml(bm.name)}">${escapeHtml(bm.name)}</div>
                <div style="display: flex; justify-content: space-between; align-items: baseline;">
                    <span style="font-size: 18px; font-weight: 800; font-family: monospace; color: var(--text-primary);">${fmtNum(bm.level, 1)}</span>
                    <span style="font-size: 11px; font-family: monospace; color: ${c1m};">1M: ${fmtSigned(bm.monthly_change_pct)}</span>
                </div>
                <div style="display: flex; justify-content: space-between; font-size: 10px; font-family: monospace; color: var(--text-muted); border-top: 1px solid rgba(255,255,255,0.06); padding-top: 6px;">
                    <span>1W: <strong style="color: ${c1w};">${fmtSigned(bm.weekly_change_pct, 1)}</strong></span>
                    <span>YTD: <strong style="color: ${cYtd};">${fmtSigned(bm.ytd_change_pct, 1)}</strong></span>
                </div>
                ${bm.low_52w != null && bm.high_52w != null ? `<div style="font-size: 9.5px; font-family: monospace; color: var(--text-muted);">52W: ${fmtNum(bm.low_52w, 0)} – ${fmtNum(bm.high_52w, 0)}</div>` : ""}
                <div style="font-size: 9.5px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${escapeHtml(bm.methodology || bm.source || "")}">${escapeHtml(bm.source || "")}</div>
            </div>
        `;
    }).join("");

    const crossStrip = crossQuotes.map(q => {
        const chartMap = { "USD/ZAR": "USDZAR", "EUR/ZAR": "EURZAR", "GBP/ZAR": "GBPZAR", "GOLD": "GOLD", "PLAT": "PLATINUM", "BRENT": "BRENT" };
        const mode = chartMap[q.code] || null;
        const clickAttr = mode ? `onclick="window.switchMacroBenchmarkMode && window.switchMacroBenchmarkMode('${mode}'); document.getElementById('sens-usdzar-card')?.scrollIntoView({behavior:'smooth',block:'nearest'});"` : "";
        const dayHtml = q.day_change_pct != null
            ? `<span style="display: block; font-size: 10px; font-family: monospace; color: ${colorForSign(q.day_change_pct)};">${fmtSigned(q.day_change_pct)} 1D</span>`
            : `<span style="display: block; font-size: 10px; color: var(--text-muted);">Reference</span>`;
        return `
            <div ${clickAttr}
                 style="${mode ? 'cursor: pointer;' : ''} padding: 10px 12px; border-radius: 10px; background: rgba(15,23,42,0.65); border: 1px solid var(--border-color);" title="${mode ? `Click to chart ${escapeHtml(q.name)} below` : escapeHtml(q.name)}">
                <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); display: block; text-transform: uppercase;">${escapeHtml(q.code)}</span>
                <span style="font-size: 14px; font-weight: 800; font-family: monospace; color: var(--text-primary);">${q.level != null ? fmtNum(q.level, 2) : "N/A"}</span>
                ${dayHtml}
            </div>
        `;
    }).join("");

    const tabBtns = LEADER_TABS.map(tab => {
        const active = tab.key === jseAiState.activeBoard;
        return `
            <button type="button" onclick="window.setJseAiLeaderBoard && window.setJseAiLeaderBoard('${tab.key}')"
                style="padding: 5px 10px; border-radius: 8px; font-size: 11px; font-weight: 700; cursor: pointer; border: 1px solid ${active ? "rgba(46, 194, 130,0.5)" : "var(--border-color)"}; background: ${active ? "rgba(46, 194, 130,0.18)" : "rgba(255,255,255,0.03)"}; color: ${active ? "#2ec282" : "var(--text-secondary)"};">
                ${escapeHtml(tab.label)}
            </button>
        `;
    }).join("");

    const leaderRows = activeRows.map(row => {
        const tk = escapeHtml(row.ticker);
        return `
            <tr onclick="window.gotoEtfRegistry && window.gotoEtfRegistry('${tk}')" style="cursor: pointer; border-bottom: 1px solid rgba(255,255,255,0.05);">
                <td style="padding: 9px 10px; font-weight: 800; color: var(--accent);">${tk}</td>
                <td style="padding: 9px 10px; color: var(--text-primary); max-width: 220px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(row.name)}</td>
                <td style="padding: 9px 10px; color: var(--text-muted);">${escapeHtml(row.sector)}</td>
                <td style="padding: 9px 10px; text-align: right; font-family: monospace; color: var(--text-primary);">R${Number(row.last_price || 0).toFixed(2)}</td>
                <td style="padding: 9px 10px; text-align: right; font-family: monospace; font-weight: 700; color: ${colorForSign(row.day_change_pct)};">${fmtSigned(row.day_change_pct)}</td>
                <td style="padding: 9px 10px; text-align: right; font-family: monospace; color: ${colorForSign(row.monthly_return_pct)};">${fmtSigned(row.monthly_return_pct)}</td>
                <td style="padding: 9px 10px; text-align: right; font-family: monospace; color: #f59e0b;">${Number(row.unusual_volume_ratio || 1).toFixed(2)}x</td>
                <td style="padding: 9px 10px; text-align: right; font-family: monospace; color: var(--text-secondary);">R${Math.round(Number(row.estimated_turnover_zar || 0)).toLocaleString("en-ZA")}</td>
                <td style="padding: 9px 10px; text-align: right; font-family: monospace; color: #38bdf8;">${Number(row.rs_alsi_score || 50).toFixed(1)}</td>
                <td style="padding: 9px 10px; text-align: right; font-family: monospace; font-weight: 800; color: var(--text-primary);">${Number(row.overall_score || 50).toFixed(1)}</td>
            </tr>
        `;
    }).join("");

    return `
        <div style="display: flex; flex-direction: column; gap: 16px;">
            <!-- Header Banner -->
            <div class="glass-box" style="padding: 16px 18px; border-radius: 14px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
                <div>
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <h3 style="margin: 0; font-size: 15px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.5px; display: flex; align-items: center; gap: 8px;">
                            <i data-lucide="bar-chart-3" style="width: 17px; height: 17px; color: #2ec282;"></i>
                            JSE Market Overview &amp; Breadth
                        </h3>
                        <span class="badge" style="background: rgba(46, 194, 130,0.14); border: 1px solid rgba(46, 194, 130,0.35); color: #2ec282; font-size: 10px; font-weight: 700;">SOURCED FROM JSE-AI</span>
                    </div>
                    <p style="margin: 4px 0 0 0; font-size: 11px; color: var(--text-muted);">${escapeHtml(data.data_notice || "")}</p>
                </div>
                <button type="button" onclick="window.refreshJseAiOverview && window.refreshJseAiOverview()" ${jseAiState.loadingOverview ? "disabled" : ""}
                    style="padding: 7px 14px; border-radius: 8px; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 11.5px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;">
                    <i data-lucide="refresh-cw" style="width: 13px; height: 13px;"></i>
                    ${jseAiState.loadingOverview ? "Refreshing..." : "Refresh Market Tape"}
                </button>
            </div>

            <!-- Benchmarks Grid -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px;">
                ${benchmarkCards}
            </div>

            <!-- Cross-Asset FX, Commodities & SA Bonds Strip -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px;">
                ${crossStrip}
            </div>

            <!-- JSE Internal Market Breadth -->
            <div class="glass-box" style="padding: 16px 18px; border-radius: 14px; display: flex; flex-direction: column; gap: 12px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                    <h4 style="margin: 0; font-size: 13px; font-weight: 800; color: var(--text-primary); display: flex; align-items: center; gap: 7px;">
                        <i data-lucide="activity" style="width: 15px; height: 15px; color: #38bdf8;"></i>
                        JSE Internal Market Breadth (${Number(breadth.total_tracked || 0)} Securities)
                    </h4>
                    <span style="font-size: 11px; color: var(--text-muted);">
                        Est. Turnover: <strong style="color: var(--text-primary);">R${Math.round(Number(breadth.estimated_turnover_zar || 0)).toLocaleString("en-ZA")}</strong> ·
                        Volume: <strong style="color: var(--text-primary);">${Math.round(Number(breadth.total_volume || 0)).toLocaleString("en-ZA")}</strong>
                    </span>
                </div>
                <div>
                    <div style="display: flex; justify-content: space-between; font-size: 11px; margin-bottom: 6px;">
                        <span style="color: #2ec282; font-weight: 700;">Advancing: ${breadth.advancers || 0} (${breadth.advancing_pct || 0}%)</span>
                        <span style="color: var(--text-muted);">Unchanged: ${breadth.unchanged || 0}</span>
                        <span style="color: #e55661; font-weight: 700;">Declining: ${breadth.decliners || 0}</span>
                    </div>
                    <div style="height: 10px; width: 100%; background: rgba(255,255,255,0.08); border-radius: 99px; overflow: hidden; display: flex;">
                        <div style="background: #2ec282; height: 100%; width: ${advPct.toFixed(1)}%;"></div>
                        <div style="background: #e55661; height: 100%; width: ${decPct.toFixed(1)}%;"></div>
                    </div>
                </div>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(125px, 1fr)); gap: 10px;">
                    <div style="background: rgba(0,0,0,0.28); border: 1px solid var(--border-color); border-radius: 10px; padding: 10px;">
                        <div style="font-size: 10px; color: var(--text-muted);">A/D Ratio</div>
                        <div style="font-size: 15px; font-weight: 800; font-family: monospace; color: var(--text-primary);">${breadth.advance_decline_ratio ?? "—"}x</div>
                    </div>
                    <div style="background: rgba(0,0,0,0.28); border: 1px solid var(--border-color); border-radius: 10px; padding: 10px;">
                        <div style="font-size: 10px; color: var(--text-muted);">Near 52W Highs</div>
                        <div style="font-size: 15px; font-weight: 800; font-family: monospace; color: #2ec282;">${breadth.new_52w_highs ?? 0}</div>
                    </div>
                    <div style="background: rgba(0,0,0,0.28); border: 1px solid var(--border-color); border-radius: 10px; padding: 10px;">
                        <div style="font-size: 10px; color: var(--text-muted);">Near 52W Lows</div>
                        <div style="font-size: 15px; font-weight: 800; font-family: monospace; color: #e55661;">${breadth.new_52w_lows ?? 0}</div>
                    </div>
                    <div style="background: rgba(0,0,0,0.28); border: 1px solid var(--border-color); border-radius: 10px; padding: 10px;">
                        <div style="font-size: 10px; color: var(--text-muted);">Above 50-DMA</div>
                        <div style="font-size: 15px; font-weight: 800; font-family: monospace; color: #38bdf8;">${breadth.above_sma50_pct ?? 0}%</div>
                    </div>
                    <div style="background: rgba(0,0,0,0.28); border: 1px solid var(--border-color); border-radius: 10px; padding: 10px;">
                        <div style="font-size: 10px; color: var(--text-muted);">Above 200-DMA</div>
                        <div style="font-size: 15px; font-weight: 800; font-family: monospace; color: #818cf8;">${breadth.above_sma200_pct ?? 0}%</div>
                    </div>
                    <div style="background: rgba(0,0,0,0.28); border: 1px solid var(--border-color); border-radius: 10px; padding: 10px;">
                        <div style="font-size: 10px; color: var(--text-muted);">Verified (.JO)</div>
                        <div style="font-size: 15px; font-weight: 800; font-family: monospace; color: var(--text-primary);">${breadth.verified_count ?? 0}/${breadth.total_tracked ?? 0}</div>
                    </div>
                </div>
            </div>

            <!-- Top 10 Market Leaders -->
            <div class="glass-box" style="padding: 16px 18px; border-radius: 14px; display: flex; flex-direction: column; gap: 12px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                    <h4 style="margin: 0; font-size: 13px; font-weight: 800; color: var(--text-primary); display: flex; align-items: center; gap: 7px;">
                        <i data-lucide="trending-up" style="width: 15px; height: 15px; color: #2ec282;"></i>
                        JSE Market Leaders (Top 10 Screen)
                    </h4>
                    <div style="display: flex; flex-wrap: wrap; gap: 6px;">${tabBtns}</div>
                </div>
                <div style="overflow-x: auto;">
                    <table style="width: 100%; border-collapse: collapse; font-size: 11.5px; text-align: left;">
                        <thead>
                            <tr style="border-bottom: 1px solid var(--border-color); color: var(--text-muted); font-size: 10px; text-transform: uppercase;">
                                <th style="padding: 8px 10px;">Ticker</th>
                                <th style="padding: 8px 10px;">Fund / Security</th>
                                <th style="padding: 8px 10px;">Category</th>
                                <th style="padding: 8px 10px; text-align: right;">Last (ZAR)</th>
                                <th style="padding: 8px 10px; text-align: right;">1D %</th>
                                <th style="padding: 8px 10px; text-align: right;">1M %</th>
                                <th style="padding: 8px 10px; text-align: right;">Vol Spike</th>
                                <th style="padding: 8px 10px; text-align: right;">Est. Turnover</th>
                                <th style="padding: 8px 10px; text-align: right;">RS vs ALSI</th>
                                <th style="padding: 8px 10px; text-align: right;">Composite</th>
                            </tr>
                        </thead>
                        <tbody>${leaderRows}</tbody>
                    </table>
                </div>
            </div>
        </div>
    `;
}

function renderMacroEconomicsSectionHtml() {
    const macro = jseAiState.macroData;
    if (!macro) {
        return `
            <div class="glass-box" style="padding: 28px; text-align: center; color: var(--text-muted); font-size: 12px; border-radius: 14px;">
                Loading South African Macroeconomic &amp; Infrastructure Engine (JSE-AI)...
            </div>
        `;
    }

    const mp = macro.monetary_policy || {};
    const econ = macro.economic_indicators || {};
    const cur = macro.currencies || {};
    const comm = macro.commodities || {};
    const glob = macro.global_context || {};
    const infra = macro.infrastructure_metrics || {};

    const baseUsdZar = Number(cur.usd_zar || 18.25);
    const baseRepo = Number(mp.sarb_repo_rate || 8.25);

    const mpcRows = (macro.sarb_mpc_trajectory || []).map(pt => `
        <div style="display: flex; justify-content: space-between; align-items: center; padding: 9px 12px; border-radius: 8px; background: rgba(0,0,0,0.28); border: 1px solid var(--border-color); font-family: monospace; font-size: 12px;">
            <span style="font-weight: 700; color: var(--text-primary);">${escapeHtml(pt.period)}</span>
            <div style="display: flex; align-items: center; gap: 10px;">
                <span style="font-size: 10px; color: var(--text-muted);">${escapeHtml(pt.type)}</span>
                <span style="font-weight: 800; padding: 2px 8px; border-radius: 6px; ${pt.type === "Actual" ? "background: rgba(245,158,11,0.15); color: #f59e0b;" : "background: rgba(46, 194, 130,0.15); color: #2ec282; border: 1px solid rgba(46, 194, 130,0.3);"}">${Number(pt.repo_rate).toFixed(2)}%</span>
            </div>
        </div>
    `).join("");

    const calRows = (macro.economic_calendar || []).map(ev => `
        <div style="padding: 10px 12px; border-radius: 8px; background: rgba(0,0,0,0.28); border: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 11.5px;">
            <div>
                <div style="display: flex; align-items: center; gap: 8px;">
                    <span style="font-family: monospace; font-weight: 800; color: var(--accent);">${escapeHtml(ev.date)}</span>
                    <span style="font-size: 10px; font-family: monospace; padding: 1px 6px; border-radius: 4px; ${ev.importance === "High" ? "background: rgba(229, 86, 97,0.18); color: #e55661; border: 1px solid rgba(229, 86, 97,0.35);" : "background: rgba(255,255,255,0.08); color: var(--text-secondary);"}">${escapeHtml(ev.importance)}</span>
                </div>
                <div style="font-weight: 700; color: var(--text-primary); margin-top: 3px;">${escapeHtml(ev.event)}</div>
            </div>
            <div style="font-family: monospace; font-size: 11px; text-align: right;">
                <div style="color: #2ec282;">Consensus: ${escapeHtml(ev.consensus)}</div>
                <div style="color: var(--text-muted);">Previous: ${escapeHtml(ev.previous)}</div>
            </div>
        </div>
    `).join("");

    const sectorRows = (macro.sector_impacts || []).map(sec => `
        <div style="padding: 12px 14px; border-radius: 10px; background: rgba(0,0,0,0.26); border: 1px solid var(--border-color); display: flex; flex-direction: column; gap: 5px;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                <span style="font-weight: 800; font-size: 12px; font-family: monospace; color: var(--text-primary);">${escapeHtml(sec.sector)}</span>
                <span style="padding: 2px 8px; border-radius: 6px; background: rgba(212, 168, 75,0.12); border: 1px solid rgba(212, 168, 75,0.3); color: var(--accent); font-size: 10px; font-weight: 700; font-family: monospace;">${escapeHtml(sec.impact)}</span>
            </div>
            <p style="margin: 0; font-size: 11.5px; color: var(--text-secondary); line-height: 1.5;">${escapeHtml(sec.reasoning)}</p>
        </div>
    `).join("");

    return `
        <div style="display: flex; flex-direction: column; gap: 16px;">
            <!-- Header -->
            <div class="glass-box" style="padding: 16px 18px; border-radius: 14px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
                <div>
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <h3 style="margin: 0; font-size: 15px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.5px;">
                            South African Macroeconomic &amp; Infrastructure Intelligence
                        </h3>
                        <span class="badge" style="background: rgba(212, 168, 75,0.12); border: 1px solid rgba(212, 168, 75,0.32); color: var(--accent); font-size: 10px; font-weight: 700;">SOURCED FROM JSE-AI</span>
                    </div>
                    <p style="margin: 4px 0 0 0; font-size: 11px; color: var(--text-muted);">${escapeHtml(macro.data_source || "SARB / StatsSA Institutional Baseline")}</p>
                </div>
                <button type="button" onclick="window.refreshJseAiMacro && window.refreshJseAiMacro(true)" ${jseAiState.loadingMacro ? "disabled" : ""}
                    style="padding: 7px 14px; border-radius: 8px; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 11.5px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;">
                    <i data-lucide="refresh-cw" style="width: 13px; height: 13px;"></i>
                    ${jseAiState.loadingMacro ? "Syncing Live FX..." : "Sync Live FX & Commodities"}
                </button>
            </div>

            <!-- 1. Primary SA Macro KPIs -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(165px, 1fr)); gap: 12px; font-family: monospace;">
                <div class="glass-box" style="padding: 14px; border-radius: 12px;">
                    <span style="font-size: 10px; color: var(--text-muted); display: block;">SARB REPO RATE</span>
                    <span style="font-size: 20px; font-weight: 800; color: #f59e0b;">${mp.sarb_repo_rate ?? "—"}%</span>
                    <span style="font-size: 10px; color: var(--text-secondary); display: block; margin-top: 3px;">Prime: ${mp.prime_lending_rate ?? "—"}%</span>
                </div>
                <div class="glass-box" style="padding: 14px; border-radius: 12px;">
                    <span style="font-size: 10px; color: var(--text-muted); display: block;">HEADLINE CPI</span>
                    <span style="font-size: 20px; font-weight: 800; color: #2ec282;">${mp.cpi_inflation ?? "—"}%</span>
                    <span style="font-size: 10px; color: var(--text-secondary); display: block; margin-top: 3px;">Band: ${escapeHtml(mp.target_band || "3-6%")} · PPI: ${mp.ppi_inflation ?? "—"}%</span>
                </div>
                <div class="glass-box" style="padding: 14px; border-radius: 12px;">
                    <span style="font-size: 10px; color: var(--text-muted); display: block;">USD / ZAR</span>
                    <span style="font-size: 20px; font-weight: 800; color: var(--accent);">R${Number(cur.usd_zar || 0).toFixed(2)}</span>
                    <span style="font-size: 10px; color: #2ec282; display: block; margin-top: 3px;">${escapeHtml(cur.zar_trend_1m || "")}</span>
                </div>
                <div class="glass-box" style="padding: 14px; border-radius: 12px;">
                    <span style="font-size: 10px; color: var(--text-muted); display: block;">SA 10Y BOND YIELD</span>
                    <span style="font-size: 20px; font-weight: 800; color: var(--text-primary);">${econ.sa_10y_bond_yield ?? "—"}%</span>
                    <span style="font-size: 10px; color: var(--text-secondary); display: block; margin-top: 3px;">Spread: +${econ.country_risk_spread_bps ?? "—"} bps</span>
                </div>
                <div class="glass-box" style="padding: 14px; border-radius: 12px;">
                    <span style="font-size: 10px; color: var(--text-muted); display: block;">GOLD BULLION</span>
                    <span style="font-size: 20px; font-weight: 800; color: #fbbf24;">$${Number(comm.gold_usd_oz || 0).toLocaleString("en-ZA")}</span>
                    <span style="font-size: 10px; color: var(--text-secondary); display: block; margin-top: 3px;">R${Number(comm.gold_zar_kg || 0).toLocaleString("en-ZA")}/kg</span>
                </div>
                <div class="glass-box" style="padding: 14px; border-radius: 12px;">
                    <span style="font-size: 10px; color: var(--text-muted); display: block;">BRENT CRUDE</span>
                    <span style="font-size: 20px; font-weight: 800; color: var(--text-primary);">$${comm.brent_crude_usd_bbl ?? "—"}</span>
                    <span style="font-size: 10px; color: var(--text-secondary); display: block; margin-top: 3px;">Platinum: $${comm.platinum_usd_oz ?? "—"}/oz</span>
                </div>
            </div>

            <!-- 2. Global Monetary Policy & China Macro Conditions -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; font-family: monospace;">
                <div class="glass-box" style="padding: 13px 15px; border-radius: 12px;">
                    <span style="font-size: 10px; color: var(--text-muted); display: block;">US FED FUNDS / US 10Y</span>
                    <span style="font-size: 14px; font-weight: 800; color: var(--accent);">${glob.us_fed_funds_pct ?? "—"}% / ${glob.us_10y_treasury_pct ?? "—"}%</span>
                    <span style="font-size: 10px; color: var(--text-secondary); display: block; margin-top: 3px;">SA-US 10Y Spread: +${glob.sa_us_10y_spread_bps ?? "—"} bps</span>
                </div>
                <div class="glass-box" style="padding: 13px 15px; border-radius: 12px;">
                    <span style="font-size: 10px; color: var(--text-muted); display: block;">S&amp;P 500 GLOBAL RISK BENCHMARK</span>
                    <span style="font-size: 14px; font-weight: 800; color: var(--text-primary);">${Number(glob.sp500_level || 0).toLocaleString("en-ZA")}</span>
                    <span style="font-size: 10px; color: #2ec282; display: block; margin-top: 3px;">${escapeHtml(glob.global_rate_cycle || "")}</span>
                </div>
                <div class="glass-box" style="padding: 13px 15px; border-radius: 12px;">
                    <span style="font-size: 10px; color: var(--text-muted); display: block;">SA REAL GDP / UNEMPLOYMENT</span>
                    <span style="font-size: 14px; font-weight: 800; color: var(--text-primary);">${econ.gdp_growth_annualized ?? "—"}% YoY · ${econ.unemployment_rate_official ?? "—"}%</span>
                    <span style="font-size: 10px; color: var(--text-secondary); display: block; margin-top: 3px;">Next-Yr GDP Forecast: ${econ.gdp_forecast_next_yr ?? "—"}% · CA: ${econ.current_account_pct_gdp ?? "—"}%</span>
                </div>
                <div class="glass-box" style="padding: 13px 15px; border-radius: 12px;">
                    <span style="font-size: 10px; color: var(--text-muted); display: block;">CHINA DEMAND CONDITIONS (FXI: ${glob.china_proxy_fxi_level ?? "—"})</span>
                    <span style="font-size: 11px; font-weight: 700; color: #fbbf24; display: block; margin-top: 4px; font-family: sans-serif;">${escapeHtml(glob.china_demand_signal || "")}</span>
                </div>
            </div>

            <!-- 3. SA Structural & Infrastructure Recovery Tracker -->
            <div class="glass-box" style="padding: 16px 18px; border-radius: 14px; display: flex; flex-direction: column; gap: 12px;">
                <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 10px; flex-wrap: wrap; gap: 8px;">
                    <div style="display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 800; text-transform: uppercase; color: var(--text-primary);">
                        <i data-lucide="zap" style="width: 15px; height: 15px; color: #2ec282;"></i>
                        South African Structural &amp; Infrastructure Recovery Tracker
                    </div>
                    <span style="padding: 3px 8px; border-radius: 6px; background: rgba(46, 194, 130,0.14); border: 1px solid rgba(46, 194, 130,0.35); color: #2ec282; font-size: 10px; font-family: monospace; font-weight: 700;">${escapeHtml(infra.status || "")}</span>
                </div>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; font-family: monospace;">
                    <div style="padding: 12px; border-radius: 10px; background: rgba(0,0,0,0.28); border: 1px solid var(--border-color);">
                        <span style="font-size: 10px; color: var(--text-muted); display: block;">ESKOM ENERGY AVAILABILITY (EAF)</span>
                        <div style="display: flex; justify-content: space-between; align-items: baseline; margin: 4px 0 6px 0;">
                            <span style="font-size: 18px; font-weight: 800; color: #2ec282;">${infra.eskom_eaf_pct ?? "—"}%</span>
                            <span style="font-size: 10px; color: #2ec282;">Target: 70%</span>
                        </div>
                        <div style="width: 100%; height: 6px; border-radius: 99px; background: rgba(255,255,255,0.08); overflow: hidden;">
                            <div style="height: 100%; background: #2ec282; width: ${Math.min(100, Number(infra.eskom_eaf_pct || 0))}%;"></div>
                        </div>
                    </div>
                    <div style="padding: 12px; border-radius: 10px; background: rgba(0,0,0,0.28); border: 1px solid var(--border-color);">
                        <span style="font-size: 10px; color: var(--text-muted); display: block;">CONSECUTIVE DAYS NO LOADSHEDDING</span>
                        <span style="font-size: 18px; font-weight: 800; color: var(--accent); display: block; margin-top: 4px;">${infra.consecutive_days_no_loadshedding ?? "—"} Days</span>
                        <span style="font-size: 10px; color: var(--text-secondary); display: block; margin-top: 3px;">+${Number(infra.private_solar_embedded_mw || 0).toLocaleString("en-ZA")} MW Private Solar</span>
                    </div>
                    <div style="padding: 12px; border-radius: 10px; background: rgba(0,0,0,0.28); border: 1px solid var(--border-color);">
                        <span style="font-size: 10px; color: var(--text-muted); display: block;">TRANSNET RAIL CORRIDOR UTILIZATION</span>
                        <div style="display: flex; justify-content: space-between; align-items: baseline; margin: 4px 0 6px 0;">
                            <span style="font-size: 18px; font-weight: 800; color: #f59e0b;">${infra.transnet_rail_utilization_pct ?? "—"}%</span>
                            <span style="font-size: 10px; color: var(--text-secondary);">Concession Ramp</span>
                        </div>
                        <div style="width: 100%; height: 6px; border-radius: 99px; background: rgba(255,255,255,0.08); overflow: hidden;">
                            <div style="height: 100%; background: #f59e0b; width: ${Math.min(100, Number(infra.transnet_rail_utilization_pct || 0))}%;"></div>
                        </div>
                    </div>
                    <div style="padding: 12px; border-radius: 10px; background: rgba(0,0,0,0.28); border: 1px solid var(--border-color);">
                        <span style="font-size: 10px; color: var(--text-muted); display: block;">TWO-POT RETAIL LIQUIDITY IMPULSE</span>
                        <span style="font-size: 18px; font-weight: 800; color: var(--text-primary); display: block; margin-top: 4px;">R${infra.two_pot_retail_liquidity_bn_zar ?? "—"}bn</span>
                        <span style="font-size: 10px; color: #2ec282; display: block; margin-top: 3px;">Direct Discretionary Support</span>
                    </div>
                </div>
            </div>

            <!-- 4. Interactive JSE Macro Shock Simulator -->
            <div class="glass-box" style="padding: 16px 18px; border-radius: 14px; border: 1px solid rgba(212, 168, 75,0.25); display: flex; flex-direction: column; gap: 14px;">
                <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 10px; flex-wrap: wrap; gap: 8px;">
                    <div style="display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 800; text-transform: uppercase; color: var(--text-primary);">
                        <i data-lucide="sliders" style="width: 15px; height: 15px; color: var(--accent);"></i>
                        Interactive JSE Macro Shock Simulator
                    </div>
                    <span style="font-size: 11px; color: var(--accent); font-family: monospace;">Stress-test sector rotation across USD/ZAR, SARB Repo &amp; Gold shocks</span>
                </div>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 14px; font-family: monospace; font-size: 11.5px;">
                    <div style="padding: 12px; border-radius: 10px; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color);">
                        <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                            <span style="color: var(--text-secondary);">USD/ZAR Shock (Base R${baseUsdZar.toFixed(2)}):</span>
                            <strong id="jse-ai-lbl-zar" style="color: var(--accent);">${jseAiState.usdZarShock >= 0 ? "+" : "-"}R${Math.abs(jseAiState.usdZarShock).toFixed(2)} (R${(baseUsdZar + jseAiState.usdZarShock).toFixed(2)})</strong>
                        </div>
                        <input id="jse-ai-slider-zar" type="range" min="-2.5" max="3.5" step="0.25" value="${jseAiState.usdZarShock}" style="width: 100%; accent-color: var(--accent); cursor: pointer;">
                        <div style="display: flex; justify-content: space-between; font-size: 9.5px; color: var(--text-muted); margin-top: 4px;">
                            <span>R${(baseUsdZar - 2.5).toFixed(2)} (Strong ZAR)</span>
                            <span>R${(baseUsdZar + 3.5).toFixed(2)} (Weak ZAR)</span>
                        </div>
                    </div>
                    <div style="padding: 12px; border-radius: 10px; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color);">
                        <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                            <span style="color: var(--text-secondary);">SARB Repo Move (Base ${baseRepo.toFixed(2)}%):</span>
                            <strong id="jse-ai-lbl-repo" style="color: #f59e0b;">${jseAiState.repoBps > 0 ? "+" : ""}${jseAiState.repoBps} bps (${(baseRepo + jseAiState.repoBps / 100).toFixed(2)}%)</strong>
                        </div>
                        <input id="jse-ai-slider-repo" type="range" min="-150" max="100" step="25" value="${jseAiState.repoBps}" style="width: 100%; accent-color: #f59e0b; cursor: pointer;">
                        <div style="display: flex; justify-content: space-between; font-size: 9.5px; color: var(--text-muted); margin-top: 4px;">
                            <span>-150 bps (Dovish Cut)</span>
                            <span>+100 bps (Hawkish)</span>
                        </div>
                    </div>
                    <div style="padding: 12px; border-radius: 10px; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color);">
                        <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                            <span style="color: var(--text-secondary);">Gold USD Price Move:</span>
                            <strong id="jse-ai-lbl-gold" style="color: #fbbf24;">${jseAiState.goldPct > 0 ? "+" : ""}${jseAiState.goldPct}%</strong>
                        </div>
                        <input id="jse-ai-slider-gold" type="range" min="-20" max="25" step="2.5" value="${jseAiState.goldPct}" style="width: 100%; accent-color: #fbbf24; cursor: pointer;">
                        <div style="display: flex; justify-content: space-between; font-size: 9.5px; color: var(--text-muted); margin-top: 4px;">
                            <span>-20% Pullback</span>
                            <span>+25% Bullion Surge</span>
                        </div>
                    </div>
                </div>
                <div id="jse-ai-shock-output" style="display: flex; flex-direction: column; gap: 12px;">
                    ${renderShockResultInnerHtml()}
                </div>
            </div>

            <!-- 5. SARB MPC Trajectory & Upcoming SA Macro Calendar -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px;">
                <div class="glass-box" style="padding: 16px 18px; border-radius: 14px; display: flex; flex-direction: column; gap: 10px;">
                    <div style="display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 800; text-transform: uppercase; color: var(--text-primary); border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                        <i data-lucide="landmark" style="width: 15px; height: 15px; color: #f59e0b;"></i>
                        SARB Repo Rate Trajectory &amp; Consensus Path
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 7px;">${mpcRows}</div>
                </div>
                <div class="glass-box" style="padding: 16px 18px; border-radius: 14px; display: flex; flex-direction: column; gap: 10px;">
                    <div style="display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 800; text-transform: uppercase; color: var(--text-primary); border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                        <i data-lucide="calendar" style="width: 15px; height: 15px; color: var(--accent);"></i>
                        Upcoming South African Macro Calendar
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 8px;">${calRows}</div>
                </div>
            </div>

            <!-- 6. JSE Sector Impact Matrix -->
            <div class="glass-box" style="padding: 16px 18px; border-radius: 14px; display: flex; flex-direction: column; gap: 10px;">
                <h4 style="margin: 0; font-size: 12.5px; font-weight: 800; text-transform: uppercase; color: var(--text-primary);">JSE Sector Impact Matrix</h4>
                <div style="display: flex; flex-direction: column; gap: 8px;">${sectorRows}</div>
            </div>
        </div>
    `;
}

function wireShockSliders() {
    const sZar = document.getElementById("jse-ai-slider-zar");
    const sRepo = document.getElementById("jse-ai-slider-repo");
    const sGold = document.getElementById("jse-ai-slider-gold");
    const baseUsdZar = Number(jseAiState.macroData?.currencies?.usd_zar || 18.25);
    const baseRepo = Number(jseAiState.macroData?.monetary_policy?.sarb_repo_rate || 8.25);

    if (sZar) {
        sZar.oninput = (e) => {
            const v = parseFloat(e.target.value);
            const lbl = document.getElementById("jse-ai-lbl-zar");
            if (lbl) lbl.textContent = `${v >= 0 ? "+" : "-"}R${Math.abs(v).toFixed(2)} (R${(baseUsdZar + v).toFixed(2)})`;
            scheduleShockSimulation(v, jseAiState.repoBps, jseAiState.goldPct);
        };
    }
    if (sRepo) {
        sRepo.oninput = (e) => {
            const v = parseInt(e.target.value, 10);
            const lbl = document.getElementById("jse-ai-lbl-repo");
            if (lbl) lbl.textContent = `${v > 0 ? "+" : ""}${v} bps (${(baseRepo + v / 100).toFixed(2)}%)`;
            scheduleShockSimulation(jseAiState.usdZarShock, v, jseAiState.goldPct);
        };
    }
    if (sGold) {
        sGold.oninput = (e) => {
            const v = parseFloat(e.target.value);
            const lbl = document.getElementById("jse-ai-lbl-gold");
            if (lbl) lbl.textContent = `${v > 0 ? "+" : ""}${v}%`;
            scheduleShockSimulation(jseAiState.usdZarShock, jseAiState.repoBps, v);
        };
    }
}

export function renderJseAiContainer() {
    if (typeof document === "undefined") return;
    const container = document.getElementById("currencies-market-overview-container");
    if (!container) return;

    const isOv = jseAiState.activeSection === "overview";
    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 16px; width: 100%;">
            <!-- JSE-AI View Switcher: Market Overview vs SA Macroeconomics -->
            <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 10px; padding: 6px 10px;">
                <div style="display: inline-flex; gap: 6px; flex-wrap: wrap;">
                    <button type="button" onclick="window.switchJseAiSection && window.switchJseAiSection('overview')"
                        style="padding: 7px 14px; border-radius: 7px; border: none; cursor: pointer; font-size: 12px; font-weight: 800; display: inline-flex; align-items: center; gap: 6px; background: ${isOv ? "var(--accent)" : "transparent"}; color: ${isOv ? "#000" : "var(--text-secondary)"};">
                        <i data-lucide="bar-chart-3" style="width: 14px; height: 14px;"></i>
                        Market Overview &amp; Breadth
                    </button>
                    <button type="button" onclick="window.switchJseAiSection && window.switchJseAiSection('macro')"
                        style="padding: 7px 14px; border-radius: 7px; border: none; cursor: pointer; font-size: 12px; font-weight: 800; display: inline-flex; align-items: center; gap: 6px; background: ${!isOv ? "var(--accent)" : "transparent"}; color: ${!isOv ? "#000" : "var(--text-secondary)"};">
                        <i data-lucide="globe-2" style="width: 14px; height: 14px;"></i>
                        SA Macroeconomics &amp; Shock Simulator
                    </button>
                </div>
                <span style="font-size: 10.5px; color: var(--text-muted);">Powered by <strong style="color: var(--accent);">JSE-AI Intelligence Engine</strong></span>
            </div>

            ${isOv ? renderMarketOverviewSectionHtml() : renderMacroEconomicsSectionHtml()}
        </div>
    `;

    if (!isOv) wireShockSliders();
    if (typeof window !== "undefined" && window.lucide && typeof window.lucide.createIcons === "function") {
        window.lucide.createIcons();
    }
}

export function initJseAiMarketOverview() {
    renderJseAiContainer();
    if (!jseAiState.overviewData && !jseAiState.loadingOverview) {
        fetchJseAiOverview(false);
    }
    if (!jseAiState.macroData && !jseAiState.loadingMacro) {
        fetchJseAiMacro(false);
    }
}

if (typeof window !== "undefined") {
    window.initJseAiMarketOverview = initJseAiMarketOverview;
    window.switchJseAiSection = (sec) => {
        jseAiState.activeSection = sec === "macro" ? "macro" : "overview";
        renderJseAiContainer();
        if (jseAiState.activeSection === "macro" && !jseAiState.macroData && !jseAiState.loadingMacro) {
            fetchJseAiMacro(false);
        }
    };
    window.setJseAiLeaderBoard = (boardKey) => {
        jseAiState.activeBoard = boardKey;
        renderJseAiContainer();
    };
    window.refreshJseAiOverview = () => fetchJseAiOverview(true);
    window.refreshJseAiMacro = (live = true) => fetchJseAiMacro(live);
}
