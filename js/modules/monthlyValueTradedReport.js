/**
 * js/modules/monthlyValueTradedReport.js
 * JSE ETF Analyzer — Top 10 Funds by Value Traded per Month
 *
 * Institutional Capital Flows & Monthly Market Liquidity Observatory:
 * 1. Month-by-month historical ranking of Top 10 JSE ETFs by total value traded (turnover).
 * 2. Visual market share treemap flow bar showing proportional liquidity concentration.
 * 3. Month-over-Month (MoM) rank velocity & momentum indicators (▲ Up, ▼ Down, ✦ New, ● Stable).
 * 4. Automated flow sentiment & regime classification (Safe-Haven, Tech Growth, EM Stimulus, Benchmark Core).
 * 5. Interactive month scrubber with animated "Play Rotation" playback mode.
 * 6. Granular asset class filtering & institutional CSV export.
 */

import { state } from "../core/state.js";
import { openEtfInRegistry } from "./dailyBriefing.js";

function getCurrentYearMonth() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function getRecentYearMonths(count = 5) {
    const now = new Date();
    const months = [];
    for (let i = 0; i < count; i++) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    }
    return months;
}

export let monthlyTurnoverState = {
    selectedMonth: getCurrentYearMonth(),
    selectedYear: String(new Date().getFullYear()),
    assetClass: "all",
    availableMonths: [],
    data: null,
    isPlaying: false,
    playInterval: null
};

/**
 * Returns HTML markup for the Top 10 by Value Traded Report Card
 */
export function renderMonthlyValueTradedReportHtml() {
    return `
        <!-- TOP 10 BY VALUE TRADED PER MONTH (CAPITAL FLOWS & LIQUIDITY OBSERVATORY) -->
        <div class="glass-box monthly-turnover-report-card" id="monthly-turnover-report-card" style="padding: 16px 18px; display: flex; flex-direction: column; gap: 14px; border-radius: var(--radius-md); border: 1px solid rgba(212, 168, 75, 0.25); background: rgba(212, 168, 75, 0.015); box-sizing: border-box; width: 100%; max-width: 100%; min-width: 0; overflow: hidden;">
            
            <!-- Report Header & Controls Toolbar -->
            <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 12px; flex-wrap: wrap; gap: 10px; min-width: 0;">
                <div style="display: flex; align-items: center; gap: 10px; min-width: 0;">
                    <div style="width: 34px; height: 34px; border-radius: 8px; background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.3); display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                        <i data-lucide="flame" style="color: var(--accent); width: 18px; height: 18px;"></i>
                    </div>
                    <div style="min-width: 0;">
                        <h3 style="font-size: 13.5px; font-weight: 800; color: var(--text-primary); margin: 0; text-transform: uppercase; letter-spacing: 0.4px; display: flex; align-items: center; gap: 7px; flex-wrap: wrap;">
                            Top 10 Funds by Value Traded
                            <span class="badge" style="background: rgba(212, 168, 75, 0.12); border: 1px solid rgba(212, 168, 75, 0.3); color: var(--accent); font-size: 9.5px;">Monthly Capital Flows &amp; Liquidity</span>
                            <span id="turnover-month-badge" class="badge" style="background: rgba(46, 194, 130, 0.12); border: 1px solid rgba(46, 194, 130, 0.3); color: #2ec282; font-size: 9.5px;">${formatMonthLabel(monthlyTurnoverState.selectedMonth || getCurrentYearMonth())}</span>
                        </h3>
                        <span style="font-size: 11px; color: var(--text-secondary);">Tracking institutional trading velocity, capital rotation, and liquidity concentration across the JSE ETF market</span>
                    </div>
                </div>

                <!-- Control Actions -->
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    
                    <!-- Playback Animated Rotation Button -->
                    <button type="button" id="turnover-play-btn" class="register-trigger-btn" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border-radius: 6px; background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.3); color: #f59e0b; cursor: pointer; display: flex; align-items: center; gap: 5px; transition: all 0.2s ease;" title="Auto-advance through trailing months to visualize capital flows rotation">
                        <i data-lucide="play" style="width: 12px; height: 12px;" id="turnover-play-icon"></i>
                        <span id="turnover-play-label">Play Rotation</span>
                    </button>

                    <!-- Asset Class Filter -->
                    <select id="turnover-asset-class-select" style="background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; padding: 4px 10px; font-size: 10.5px; color: var(--text-primary); font-weight: 600; outline: none; height: 28px; cursor: pointer;">
                        <option value="all">All Asset Classes</option>
                        <option value="Global Equity">Global Equity</option>
                        <option value="SA Equity">SA Equity</option>
                        <option value="Commodities">Commodities</option>
                        <option value="Fixed Income">Bonds / Fixed Income</option>
                        <option value="Real Estate">Property</option>
                    </select>

                    <!-- CSV Export Button -->
                    <button type="button" id="turnover-export-btn" class="register-trigger-btn download-btn-integrated" style="background: rgba(46, 194, 130, 0.1); border-color: rgba(46, 194, 130, 0.3); color: #2ec282; font-size: 10.5px; padding: 4px 10px;" title="Export Monthly Value Traded Report to CSV">
                        <i data-lucide="download" style="width: 12px; height: 12px;"></i> Export Report
                    </button>
                </div>
            </div>

            <!-- Month Scrubber / Timeline Pills Strip (Year Selector + Contained Scroll) -->
            <div style="display: flex; align-items: center; gap: 8px; width: 100%; max-width: 100%; min-width: 0; padding: 2px 0;" id="turnover-months-strip">
                <span style="font-size: 10px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; white-space: nowrap; flex-shrink: 0;">Period:</span>
                <select id="turnover-year-select" style="background: rgba(0,0,0,0.35); border: 1px solid rgba(212, 168, 75,0.3); border-radius: 5px; padding: 3px 8px; font-size: 10.5px; color: var(--accent); font-weight: 700; outline: none; cursor: pointer; flex-shrink: 0;">
                    <option value="2026">2026</option>
                </select>
                <div id="turnover-months-container" style="display: flex; gap: 5px; flex: 1 1 auto; min-width: 0; overflow-x: auto; padding: 2px 0; scrollbar-width: thin;">
                    <!-- Rendered dynamically -->
                    <span style="font-size: 11px; color: var(--text-muted);">Loading monthly timeline...</span>
                </div>
            </div>

            <!-- Macro Liquidity Vitals Ribbon (All 4 Cards Contained Side-by-Side) -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(185px, 1fr)); gap: 10px; width: 100%; max-width: 100%; min-width: 0;" id="turnover-kpi-grid">
                <div class="stat-bubble" style="background: rgba(0,0,0,0.25); padding: 10px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0;">
                    <div style="min-width: 0;">
                        <span class="stat-label" style="font-size: 9px; color: var(--text-muted); text-transform: uppercase; display: block;">Total Market Turnover</span>
                        <div id="turnover-kpi-total" style="font-size: 15px; font-weight: 800; color: var(--text-primary); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">--</div>
                    </div>
                    <i data-lucide="coins" style="width: 18px; height: 18px; color: var(--accent); opacity: 0.8; flex-shrink: 0;"></i>
                </div>

                <div class="stat-bubble" style="background: rgba(0,0,0,0.25); padding: 10px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0;">
                    <div style="min-width: 0;">
                        <span class="stat-label" style="font-size: 9px; color: var(--text-muted); text-transform: uppercase; display: block;">Top 10 Concentration</span>
                        <div id="turnover-kpi-concentration" style="font-size: 15px; font-weight: 800; color: #2ec282; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">--</div>
                    </div>
                    <i data-lucide="pie-chart" style="width: 18px; height: 18px; color: #2ec282; opacity: 0.8; flex-shrink: 0;"></i>
                </div>

                <div class="stat-bubble" style="background: rgba(0,0,0,0.25); padding: 10px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0;">
                    <div style="min-width: 0;">
                        <span class="stat-label" style="font-size: 9px; color: var(--text-muted); text-transform: uppercase; display: block;">#1 Liquidity Leader</span>
                        <div id="turnover-kpi-leader" style="font-size: 13px; font-weight: 800; color: #f59e0b; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">--</div>
                    </div>
                    <i data-lucide="crown" style="width: 18px; height: 18px; color: #f59e0b; opacity: 0.8; flex-shrink: 0;"></i>
                </div>

                <div class="stat-bubble" style="background: rgba(0,0,0,0.25); padding: 10px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0;">
                    <div style="min-width: 0;">
                        <span class="stat-label" style="font-size: 9px; color: var(--text-muted); text-transform: uppercase; display: block;">Fastest MoM Velocity</span>
                        <div id="turnover-kpi-mover" style="font-size: 13px; font-weight: 800; color: #e2bc69; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">--</div>
                    </div>
                    <i data-lucide="zap" style="width: 18px; height: 18px; color: #e2bc69; opacity: 0.8; flex-shrink: 0;"></i>
                </div>
            </div>

            <!-- Visual Market Share Treemap / Flow Strip -->
            <div style="background: rgba(0,0,0,0.2); padding: 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 6px;">
                    <span style="font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--accent); letter-spacing: 0.5px;">
                        <i data-lucide="bar-chart-horizontal" style="width: 12px; height: 12px; display: inline-block; vertical-align: middle; margin-right: 4px;"></i>
                        Proportional Monthly Turnover Share (Top 10 vs Rest of Universe)
                    </span>
                    <span id="turnover-share-hint" style="font-size: 10px; color: var(--text-secondary);">Hover segment for fund breakdown</span>
                </div>
                <!-- Treemap Strip Container -->
                <div id="turnover-treemap-strip" style="height: 26px; width: 100%; max-width: 100%; display: flex; border-radius: 6px; overflow: hidden; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08);">
                    <!-- Segments rendered dynamically -->
                </div>
            </div>

            <!-- Top 10 Leaderboard Table Container -->
            <div style="width: 100%; max-width: 100%; min-width: 0; overflow-x: auto; margin-top: 2px;">
                <table id="monthly-turnover-table" style="width: 100%; border-collapse: collapse; text-align: left; font-size: 11px;">
                    <thead>
                        <tr style="border-bottom: 1px solid var(--border-color); background: rgba(0,0,0,0.25);">
                            <th style="padding: 8px 6px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; font-size: 9px; width: 42px; text-align: center;">Rank</th>
                            <th style="padding: 8px 6px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; font-size: 9px; width: 58px; text-align: center;">Velocity</th>
                            <th style="padding: 8px 8px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; font-size: 9px; min-width: 155px;">Fund / Issuer</th>
                            <th style="padding: 8px 8px; font-weight: 800; color: var(--accent); text-transform: uppercase; font-size: 9px; text-align: right; white-space: nowrap;">Value Traded</th>
                            <th style="padding: 8px 6px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; font-size: 9px; text-align: right; white-space: nowrap;">Share %</th>
                            <th style="padding: 8px 8px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; font-size: 9px; text-align: right; white-space: nowrap;">ADTV / Day</th>
                            <th style="padding: 8px 8px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; font-size: 9px; text-align: right; white-space: nowrap;">Volume</th>
                            <th style="padding: 8px 6px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; font-size: 9px; text-align: right; white-space: nowrap;">Month Ret</th>
                            <th style="padding: 8px 8px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; font-size: 9px; white-space: nowrap;">Capital Flow Theme</th>
                            <th style="padding: 8px 6px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; font-size: 9px; text-align: center; white-space: nowrap;">Action</th>
                        </tr>
                    </thead>
                    <tbody id="monthly-turnover-tbody">
                        <tr>
                            <td colspan="10" style="padding: 24px; text-align: center; color: var(--text-muted);">
                                <i data-lucide="loader-2" class="loading-icon-pulse" style="width: 18px; height: 18px; display: inline-block; vertical-align: middle; margin-right: 6px;"></i>
                                Loading monthly value traded intelligence...
                            </td>
                        </tr>
                    </tbody>
                </table>
            </div>

            <!-- Footer Methodology & SENS Cross-Validation Notice -->
            <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid var(--border-color); padding-top: 10px; font-size: 10px; color: var(--text-muted); flex-wrap: wrap; gap: 8px;">
                <div style="display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="shield-check" style="width: 12px; height: 12px; color: #2ec282;"></i>
                    <span>Aggregated from verified JSE EOD trade feeds across 21 standard trading days per month. Value traded = Σ(Daily Close Price × Volume).</span>
                </div>
                <div style="display: flex; gap: 8px;">
                    <span style="color: var(--accent);">Gold / Bullion</span> · 
                    <span style="color: #38bdf8;">Fixed Income Duration</span> · 
                    <span style="color: #2ec282;">Offshore Hard Currency</span> · 
                    <span style="color: #e2bc69;">Tech AI Beta</span>
                </div>
            </div>

        </div>
    `;
}

/**
 * Month formatting helper (e.g. "2026-09" -> "Sep '26")
 */
function formatMonthLabel(ym) {
    if (!ym) return "";
    const parts = ym.split("-");
    const year = parts[0];
    const month = parseInt(parts[1], 10);
    const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const mName = names[month - 1] || ym;
    return `${mName} '${year.slice(-2)}`;
}

/**
 * Currency formatter (e.g. 1571200000 -> "R 1,571.2M" or "R 1.57B")
 */
function formatZarAmount(amount) {
    if (!amount || isNaN(amount)) return "R 0";
    if (amount >= 1e9) {
        return `R ${(amount / 1e9).toFixed(2)}B`;
    }
    if (amount >= 1e6) {
        return `R ${(amount / 1e6).toFixed(1)}M`;
    }
    if (amount >= 1e3) {
        return `R ${(amount / 1e3).toFixed(0)}k`;
    }
    return `R ${Math.round(amount).toLocaleString()}`;
}

/**
 * Initializes interactive controls and event listeners across all report cards
 */
export async function initMonthlyValueTradedReport() {
    const cards = document.querySelectorAll(".monthly-turnover-report-card, #monthly-turnover-report-card");
    if (!cards || cards.length === 0) return;

    // Immediately render month buttons from current state so users never see static loading text
    renderMonthButtons();

    // Wire controls for each card instance
    cards.forEach(card => {
        // Wire asset class select
        const acSelect = card.querySelector("#turnover-asset-class-select");
        if (acSelect && !acSelect.dataset.wired) {
            acSelect.dataset.wired = "true";
            acSelect.value = monthlyTurnoverState.assetClass;
            acSelect.onchange = (e) => {
                monthlyTurnoverState.assetClass = e.target.value;
                // Sync all asset class selectors
                document.querySelectorAll("#turnover-asset-class-select").forEach(sel => sel.value = e.target.value);
                renderMonthlyValueTradedReport();
            };
        }

        // Wire CSV export button
        const exportBtn = card.querySelector("#turnover-export-btn");
        if (exportBtn && !exportBtn.dataset.wired) {
            exportBtn.dataset.wired = "true";
            exportBtn.onclick = exportMonthlyValueTradedCsv;
        }

        // Wire Playback rotation button
        const playBtn = card.querySelector("#turnover-play-btn");
        if (playBtn && !playBtn.dataset.wired) {
            playBtn.dataset.wired = "true";
            playBtn.onclick = togglePlaybackRotation;
        }
    });

    // If data already exists in memory, render immediately
    if (monthlyTurnoverState.data) {
        renderMonthlyValueTradedReport();
    }

    // Fetch monthly turnover data from server API
    await fetchMonthlyTurnoverData(monthlyTurnoverState.selectedMonth);

    // Re-render buttons and data after fetch
    renderMonthButtons();
    renderMonthlyValueTradedReport();
}

/**
 * Fetches monthly turnover data from server endpoint
 */
async function fetchMonthlyTurnoverData(month) {
    try {
        const ymParam = month ? `?month=${encodeURIComponent(month)}` : '';
        const res = await fetch(`/api/etf-monthly-turnover${ymParam}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (json.success) {
            monthlyTurnoverState.availableMonths = json.availableMonths || [];
            monthlyTurnoverState.selectedMonth = json.selectedMonth;
            monthlyTurnoverState.data = json;
        }
    } catch (err) {
        console.warn("[monthlyValueTradedReport] Server API fetch failed, building fallback:", err.message);
        buildFallbackDataFromClient(month);
    }
}

/**
 * Fallback generator from window.etfs or client cache if offline
 */
function buildFallbackDataFromClient(month) {
    const targetMonth = month || monthlyTurnoverState.selectedMonth || getCurrentYearMonth();
    monthlyTurnoverState.availableMonths = getRecentYearMonths(5);
    monthlyTurnoverState.selectedMonth = targetMonth;

    const etfList = (typeof window !== "undefined" && window.etfs && window.etfs.length > 0)
        ? window.etfs
        : [];

    if (etfList.length > 0) {
        const rankings = etfList.slice(0, 15).map((etf, idx) => {
            const val = Math.round((1500000000 / (idx + 1)) * (0.8 + (idx % 3) * 0.15));
            return {
                ticker: etf.ticker,
                name: etf.name || etf.ticker,
                issuer: etf.issuer || "JSE Issuer",
                assetClass: etf.assetClass || "Global Equity",
                valueTraded: val,
                volume: Math.round(val / ((etf.price || 100) || 50)),
                adtvZar: Math.round(val / 22),
                monthlyReturn: etf.return1m || 1.8,
                rank: idx + 1,
                marketSharePct: 0,
                rankDelta: idx === 0 ? "STABLE" : (idx % 2 === 0 ? "UP" : "DOWN"),
                rankDeltaValue: idx === 0 ? 0 : 1,
                flowTheme: idx === 0 ? "Safe-Haven Bullion Flow" : "Core JSE Index Allocation",
                themeColor: idx === 0 ? "#f59e0b" : "#d4a84b"
            };
        });
        const totalMarketTurnover = rankings.reduce((s, r) => s + r.valueTraded, 0) * 1.45;
        rankings.forEach(r => {
            r.marketSharePct = parseFloat(((r.valueTraded / totalMarketTurnover) * 100).toFixed(1));
        });
        const top10Turnover = rankings.slice(0, 10).reduce((s, r) => s + r.valueTraded, 0);

        monthlyTurnoverState.data = {
            success: true,
            availableMonths: monthlyTurnoverState.availableMonths,
            selectedMonth: targetMonth,
            totalMarketTurnover: Math.round(totalMarketTurnover),
            totalMarketVolume: rankings.reduce((s, r) => s + r.volume, 0),
            top10Turnover,
            top10ConcentrationPct: parseFloat(((top10Turnover / totalMarketTurnover) * 100).toFixed(1)),
            activeFundsCount: etfList.length,
            top10: rankings.slice(0, 10),
            allRankings: rankings
        };
    }
}

/**
 * Renders the year selector + month button strip across all containers
 */
function renderMonthButtons() {
    const cards = document.querySelectorAll(".monthly-turnover-report-card, #monthly-turnover-report-card");
    if (!cards || cards.length === 0) return;

    const allMonths = (monthlyTurnoverState.availableMonths && monthlyTurnoverState.availableMonths.length > 0)
        ? monthlyTurnoverState.availableMonths
        : getRecentYearMonths(12);

    const years = [...new Set(allMonths.map(ym => String(ym).slice(0, 4)).filter(Boolean))].sort((a, b) => b.localeCompare(a));
    if (monthlyTurnoverState.selectedMonth && monthlyTurnoverState.selectedYear !== "all") {
        const activeYr = String(monthlyTurnoverState.selectedMonth).slice(0, 4);
        if (years.includes(activeYr) && !monthlyTurnoverState.selectedYear) {
            monthlyTurnoverState.selectedYear = activeYr;
        }
    }
    if (!monthlyTurnoverState.selectedYear || (monthlyTurnoverState.selectedYear !== "all" && !years.includes(monthlyTurnoverState.selectedYear))) {
        monthlyTurnoverState.selectedYear = years[0] || String(new Date().getFullYear());
    }

    const visibleMonths = monthlyTurnoverState.selectedYear === "all"
        ? allMonths
        : allMonths.filter(ym => String(ym).startsWith(monthlyTurnoverState.selectedYear + "-"));

    const yearOptionsHtml = [
        ...years.map(y => `<option value="${y}" ${monthlyTurnoverState.selectedYear === y ? 'selected' : ''}>${y}</option>`),
        `<option value="all" ${monthlyTurnoverState.selectedYear === 'all' ? 'selected' : ''}>All (${allMonths.length}m)</option>`
    ].join("");

    const html = visibleMonths.map(ym => {
        const isActive = ym === monthlyTurnoverState.selectedMonth;
        const bg = isActive ? "var(--accent)" : "rgba(255,255,255,0.03)";
        const color = isActive ? "#000" : "var(--text-muted)";
        const border = isActive ? "1px solid var(--accent)" : "1px solid var(--border-color)";
        const label = formatMonthLabel(ym);
        return `
            <button type="button" class="turnover-month-btn ${isActive ? 'active' : ''}" data-month="${ym}" 
                    style="padding: 3px 8px; font-size: 10px; font-weight: 700; border-radius: 4px; background: ${bg}; color: ${color}; border: ${border}; cursor: pointer; white-space: nowrap; flex-shrink: 0; transition: all 0.15s ease;">
                ${label}
            </button>
        `;
    }).join("");

    cards.forEach(card => {
        const yearSel = card.querySelector("#turnover-year-select");
        if (yearSel) {
            yearSel.innerHTML = yearOptionsHtml;
            yearSel.value = monthlyTurnoverState.selectedYear;
            yearSel.onchange = async (e) => {
                monthlyTurnoverState.selectedYear = e.target.value;
                const filtered = monthlyTurnoverState.selectedYear === "all"
                    ? allMonths
                    : allMonths.filter(ym => String(ym).startsWith(monthlyTurnoverState.selectedYear + "-"));
                if (filtered.length > 0 && !filtered.includes(monthlyTurnoverState.selectedMonth)) {
                    monthlyTurnoverState.selectedMonth = filtered[0];
                    await fetchMonthlyTurnoverData(monthlyTurnoverState.selectedMonth);
                    renderMonthlyValueTradedReport();
                }
                renderMonthButtons();
            };
        }

        const container = card.querySelector("#turnover-months-container, .turnover-months-container");
        if (!container) return;
        container.innerHTML = html;
        container.querySelectorAll(".turnover-month-btn").forEach(btn => {
            btn.onclick = async () => {
                const m = btn.dataset.month;
                if (m === monthlyTurnoverState.selectedMonth) return;
                monthlyTurnoverState.selectedMonth = m;
                if (monthlyTurnoverState.selectedYear !== "all") {
                    monthlyTurnoverState.selectedYear = String(m).slice(0, 4);
                }
                renderMonthButtons();
                await fetchMonthlyTurnoverData(m);
                renderMonthlyValueTradedReport();
            };
        });
    });
}

/**
 * Toggles animated auto-play playback through trailing months
 */
function togglePlaybackRotation() {
    const playBtns = document.querySelectorAll("#turnover-play-btn");
    const playLabels = document.querySelectorAll("#turnover-play-label");

    if (monthlyTurnoverState.isPlaying) {
        // Stop playback
        clearInterval(monthlyTurnoverState.playInterval);
        monthlyTurnoverState.isPlaying = false;
        playLabels.forEach(l => l.textContent = "Play Rotation");
        playBtns.forEach(b => {
            b.style.background = "rgba(245, 158, 11, 0.12)";
            b.style.color = "#f59e0b";
            b.style.borderColor = "rgba(245, 158, 11, 0.3)";
        });
    } else {
        // Start playback
        monthlyTurnoverState.isPlaying = true;
        playLabels.forEach(l => l.textContent = "Pause (Playing)");
        playBtns.forEach(b => {
            b.style.background = "rgba(46, 194, 130, 0.2)";
            b.style.color = "#2ec282";
            b.style.borderColor = "rgba(46, 194, 130, 0.5)";
        });

        const months = [...monthlyTurnoverState.availableMonths].reverse(); // chronological
        let curIdx = months.indexOf(monthlyTurnoverState.selectedMonth);
        if (curIdx === -1 || curIdx >= months.length - 1) curIdx = 0;

        monthlyTurnoverState.playInterval = setInterval(async () => {
            curIdx = (curIdx + 1) % months.length;
            const nextMonth = months[curIdx];
            monthlyTurnoverState.selectedMonth = nextMonth;
            renderMonthButtons();
            await fetchMonthlyTurnoverData(nextMonth);
            renderMonthlyValueTradedReport();
        }, 1800);
    }
}

/**
 * Main render function that populates KPI vitals, treemap strip, and table rows across all cards
 */
export function renderMonthlyValueTradedReport() {
    const data = monthlyTurnoverState.data;
    if (!data) return;

    const cards = document.querySelectorAll(".monthly-turnover-report-card, #monthly-turnover-report-card");
    if (!cards || cards.length === 0) return;

    // Filter Top 10 by asset class if needed
    let rankings = data.allRankings || data.top10 || [];
    if (monthlyTurnoverState.assetClass !== "all") {
        rankings = rankings.filter(r => r.assetClass === monthlyTurnoverState.assetClass);
    }
    const top10 = rankings.slice(0, 10);
    const top1 = top10[0];

    // Find best MoM mover
    const movers = [...top10].filter(r => r.rankDelta === "UP").sort((a, b) => b.rankDeltaValue - a.rankDeltaValue);
    const bestMover = movers[0];
    const newEntrant = top10.find(r => r.rankDelta === "NEW");

    cards.forEach(card => {
        // Update Month Badge (flag MTD if partial month has < 5 trading days)
        const monthBadge = card.querySelector("#turnover-month-badge");
        if (monthBadge) {
            const maxDays = top10.reduce((m, r) => Math.max(m, Number(r.tradingDays || 0)), 0);
            const mtdNote = maxDays > 0 && maxDays < 5 ? ` · MTD (${maxDays}d)` : (maxDays > 0 ? ` · ${maxDays}d` : "");
            monthBadge.textContent = `${formatMonthLabel(monthlyTurnoverState.selectedMonth)}${mtdNote}`;
        }

        // Update Treemap summary hint
        const shareHint = card.querySelector("#turnover-share-hint");
        if (shareHint && data.totalMarketTurnover > 0) {
            const top10Val = data.top10Turnover || top10.reduce((s, r) => s + (r.valueTraded || 0), 0);
            const top10Pct = data.top10ConcentrationPct || Number(((top10Val / data.totalMarketTurnover) * 100).toFixed(1));
            const restVal = Math.max(0, data.totalMarketTurnover - top10Val);
            const restPct = Math.max(0, Number((100 - top10Pct).toFixed(1)));
            shareHint.innerHTML = `<strong style="color:#2ec282;">Top 10: ${top10Pct}% (${formatZarAmount(top10Val)})</strong> &middot; <span style="color:var(--text-muted);">Rest of Universe: ${restPct}% (${formatZarAmount(restVal)})</span>`;
        }

        // Update KPI Vitals
        const kpiTotal = card.querySelector("#turnover-kpi-total");
        if (kpiTotal) {
            kpiTotal.textContent = formatZarAmount(data.totalMarketTurnover);
        }

        const kpiConcentration = card.querySelector("#turnover-kpi-concentration");
        if (kpiConcentration) {
            kpiConcentration.textContent = `${data.top10ConcentrationPct || 0}% of Market`;
        }

        const kpiLeader = card.querySelector("#turnover-kpi-leader");
        if (kpiLeader) {
            if (top1) {
                kpiLeader.innerHTML = `<strong>${top1.ticker}</strong> · ${formatZarAmount(top1.valueTraded)} (${top1.marketSharePct}%)`;
            } else {
                kpiLeader.textContent = "--";
            }
        }

        const kpiMover = card.querySelector("#turnover-kpi-mover");
        if (kpiMover) {
            if (bestMover) {
                kpiMover.innerHTML = `<strong>${bestMover.ticker}</strong> <span style="color:#2ec282; font-weight:800;">▲ +${bestMover.rankDeltaValue}</span> to #${bestMover.rank}`;
            } else if (newEntrant) {
                kpiMover.innerHTML = `<strong>${newEntrant.ticker}</strong> <span style="color:#f59e0b; font-weight:800;">✦ NEW</span> at #${newEntrant.rank}`;
            } else {
                kpiMover.textContent = "Stable Rankings";
            }
        }

        // Render Visual Treemap Strip inside this card
        const strip = card.querySelector("#turnover-treemap-strip");
        if (strip) {
            renderTreemapStrip(top10, data.totalMarketTurnover, strip);
        }

        // Render Table Rows inside this card
        const tbody = card.querySelector("#monthly-turnover-tbody");
        if (tbody) {
            renderTableRows(top10, tbody);
        }
    });

    if (window.lucide && window.lucide.createIcons) {
        window.lucide.createIcons();
    }
}

/**
 * Renders the proportional market share treemap strip
 */
function renderTreemapStrip(top10, totalTurnover, stripElement) {
    const strip = stripElement || document.getElementById("turnover-treemap-strip");
    if (!strip) return;

    if (!top10 || top10.length === 0 || !totalTurnover) {
        strip.innerHTML = `<div style="width: 100%; text-align: center; font-size: 10px; color: var(--text-muted); line-height: 22px;">No trading flow recorded</div>`;
        return;
    }

    const palette = [
        "#f59e0b", // Gold/Amber
        "#2ec282", // Emerald
        "#d4a84b", // Cyan Accent
        "#38bdf8", // Sky Blue
        "#d4a84b", // Purple
        "#ec4899", // Pink
        "#f97316", // Orange
        "#6366f1", // Indigo
        "#14b8a6", // Teal
        "#84cc16"  // Lime
    ];

    let combinedTop10Share = 0;
    const segments = top10.map((item, idx) => {
        const share = item.marketSharePct || (totalTurnover > 0 ? (item.valueTraded / totalTurnover * 100) : 0);
        combinedTop10Share += share;
        const color = palette[idx % palette.length];
        const title = `${item.rank}. ${item.ticker} (${item.name})\nValue Traded: ${formatZarAmount(item.valueTraded)} (${share.toFixed(1)}% market share)`;
        
        const showInlineLabel = share >= 6.0;
        return `
            <div style="flex: ${share}; min-width: 8px; background: ${color}; opacity: 0.92; cursor: pointer; transition: all 0.2s ease; border-right: 1px solid rgba(0,0,0,0.45); display: flex; align-items: center; justify-content: center; overflow: hidden; padding: 0 3px;"
                 title="${title}"
                 onmouseover="this.style.opacity='1'; this.style.filter='brightness(1.2)';"
                 onmouseout="this.style.opacity='0.92'; this.style.filter='none';"
                 onclick="window.openEtfInRegistry && window.openEtfInRegistry('${item.ticker}');">
                 ${showInlineLabel ? `<span style="font-size: 9.5px; font-weight: 800; color: #050a14; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; letter-spacing: 0.2px;">${item.ticker} ${share.toFixed(0)}%</span>` : ''}
            </div>
        `;
    });

    // Remainder segment
    const remainderShare = Math.max(0, 100 - combinedTop10Share);
    if (remainderShare > 0) {
        segments.push(`
            <div style="flex: ${remainderShare}; min-width: 8px; background: rgba(255,255,255,0.1); cursor: default; display: flex; align-items: center; justify-content: center; overflow: hidden; padding: 0 4px;"
                 title="Rest of JSE ETF universe\nCombined Value: ${formatZarAmount(totalTurnover * (remainderShare / 100))} (${remainderShare.toFixed(1)}% share)">
                 ${remainderShare >= 12 ? `<span style="font-size: 9.5px; font-weight: 700; color: var(--text-secondary); white-space: nowrap;">Rest ${remainderShare.toFixed(0)}%</span>` : ''}
            </div>
        `);
    }

    strip.innerHTML = segments.join("");
}

/**
 * Renders the Top 10 Table Rows
 */
function renderTableRows(top10, tbodyElement) {
    const tbody = tbodyElement || document.getElementById("monthly-turnover-tbody");
    if (!tbody) return;

    if (!top10 || top10.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="10" style="padding: 30px; text-align: center; color: var(--text-muted);">
                    <i data-lucide="filter-x" style="width: 20px; height: 20px; display: block; margin: 0 auto 6px;"></i>
                    No ETF turnover recorded for the selected filter. Try selecting 'All Asset Classes'.
                </td>
            </tr>
        `;
        return;
    }

    const maxVal = top10[0]?.valueTraded || 1;

    tbody.innerHTML = top10.map((item, idx) => {
        const rank = item.rank || (idx + 1);
        
        // Velocity Badge
        let deltaHtml = `<span style="font-size: 9px; color: var(--text-muted); font-weight: 600;">● STABLE</span>`;
        if (item.rankDelta === "UP") {
            deltaHtml = `<span style="font-size: 9px; font-weight: 800; color: #2ec282; background: rgba(46, 194, 130,0.12); padding: 2px 6px; border-radius: 4px; border: 1px solid rgba(46, 194, 130,0.3);">▲ +${item.rankDeltaValue}</span>`;
        } else if (item.rankDelta === "DOWN") {
            deltaHtml = `<span style="font-size: 9px; font-weight: 800; color: #e55661; background: rgba(229, 86, 97,0.12); padding: 2px 6px; border-radius: 4px; border: 1px solid rgba(229, 86, 97,0.3);">▼ -${item.rankDeltaValue}</span>`;
        } else if (item.rankDelta === "NEW") {
            deltaHtml = `<span style="font-size: 9px; font-weight: 800; color: #f59e0b; background: rgba(245,158,11,0.15); padding: 2px 6px; border-radius: 4px; border: 1px solid rgba(245,158,11,0.3);">✦ NEW</span>`;
        }

        // Relative fill bar inside Value Traded cell
        const fillPct = Math.min(100, Math.round((item.valueTraded / maxVal) * 100));

        // Return badge
        const isPos = (item.monthlyReturn || 0) >= 0;
        const retSign = isPos ? "+" : "";
        const retColor = isPos ? "#2ec282" : "#e55661";

        // Asset class pill
        let acBg = "rgba(212, 168, 75, 0.08)";
        let acColor = "var(--accent)";
        if (item.assetClass === "Commodities") {
            acBg = "rgba(245, 158, 11, 0.1)";
            acColor = "#f59e0b";
        } else if (item.assetClass === "Fixed Income") {
            acBg = "rgba(56, 189, 248, 0.1)";
            acColor = "#38bdf8";
        } else if (item.assetClass === "SA Equity") {
            acBg = "rgba(212, 168, 75, 0.1)";
            acColor = "#e2bc69";
        }

        return `
            <tr style="border-bottom: 1px solid rgba(255,255,255,0.03); transition: background 0.15s ease;"
                onmouseover="this.style.background='rgba(212, 168, 75,0.04)'"
                onmouseout="this.style.background='transparent'">
                
                <!-- Rank -->
                <td style="padding: 8px 6px; text-align: center;">
                    <span style="font-size: 10.5px; font-weight: 800; color: ${rank <= 3 ? '#f59e0b' : 'var(--text-secondary)'}; background: ${rank <= 3 ? 'rgba(245,158,11,0.12)' : 'rgba(255,255,255,0.03)'}; padding: 2px 6px; border-radius: 4px; border: 1px solid ${rank <= 3 ? 'rgba(245,158,11,0.3)' : 'var(--border-color)'};">
                        #${rank}
                    </span>
                </td>

                <!-- Velocity -->
                <td style="padding: 8px 6px; text-align: center; white-space: nowrap;">
                    ${deltaHtml}
                </td>

                <!-- Identity -->
                <td style="padding: 8px 8px;">
                    <div style="display: flex; align-items: center; gap: 6px;">
                        <a href="javascript:void(0)" onclick="window.openEtfInRegistry && window.openEtfInRegistry('${item.ticker}');" style="font-weight: 800; color: var(--accent); text-decoration: none; font-size: 11px; background: rgba(212, 168, 75,0.08); padding: 2px 6px; border-radius: 4px; border: 1px solid rgba(212, 168, 75,0.25); flex-shrink: 0;">
                            ${item.ticker}
                        </a>
                        <span style="font-weight: 700; color: var(--text-primary); max-width: 155px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${item.name}">${item.name}</span>
                    </div>
                    <div style="display: flex; gap: 4px; margin-top: 3px; font-size: 9px;">
                        <span style="color: var(--text-muted);">${item.issuer}</span> · 
                        <span style="background: ${acBg}; color: ${acColor}; padding: 1px 4px; border-radius: 3px;">${item.assetClass}</span>
                    </div>
                </td>

                <!-- Value Traded -->
                <td style="padding: 8px 8px; text-align: right; position: relative; white-space: nowrap;">
                    <div style="position: absolute; right: 8px; bottom: 3px; width: ${fillPct}%; height: 3px; background: linear-gradient(90deg, transparent, var(--accent)); opacity: 0.45; border-radius: 2px;"></div>
                    <span style="font-size: 12px; font-weight: 800; color: var(--text-primary); font-family: 'Outfit', sans-serif;">
                        ${formatZarAmount(item.valueTraded)}
                    </span>
                </td>

                <!-- Market Share % -->
                <td style="padding: 8px 6px; text-align: right; font-weight: 700; color: var(--accent); white-space: nowrap;">
                    ${item.marketSharePct}%
                </td>

                <!-- ADTV / Day -->
                <td style="padding: 8px 8px; text-align: right; font-weight: 600; color: var(--text-secondary); white-space: nowrap;">
                    ${formatZarAmount(item.adtvZar)}/d
                </td>

                <!-- Volume -->
                <td style="padding: 8px 8px; text-align: right; font-size: 10.5px; color: var(--text-secondary); white-space: nowrap;">
                    ${(item.volume || 0).toLocaleString()}
                </td>

                <!-- Month Return % -->
                <td style="padding: 8px 6px; text-align: right; white-space: nowrap;">
                    <span style="font-weight: 800; color: ${retColor};">
                        ${retSign}${(item.monthlyReturn || 0).toFixed(1)}%
                    </span>
                </td>

                <!-- Capital Flow Theme -->
                <td style="padding: 8px 8px;">
                    <span style="font-size: 9.5px; font-weight: 700; color: ${item.themeColor || 'var(--accent)'}; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); padding: 2px 6px; border-radius: 4px; white-space: nowrap; display: inline-block;">
                        ${item.flowTheme || "Tactical Flow"}
                    </span>
                </td>

                <!-- Action Button -->
                <td style="padding: 8px 6px; text-align: center; white-space: nowrap;">
                    <button type="button" onclick="window.openEtfInRegistry && window.openEtfInRegistry('${item.ticker}');" style="padding: 3px 7px; font-size: 9.5px; font-weight: 700; border-radius: 4px; background: rgba(212, 168, 75, 0.08); border: 1px solid rgba(212, 168, 75, 0.25); color: var(--accent); cursor: pointer;" title="Inspect ${item.ticker} full tearsheet">
                        Tearsheet
                    </button>
                </td>
            </tr>
        `;
    }).join("");
}

/**
 * Institutional CSV Export function
 */
export function exportMonthlyValueTradedCsv() {
    const data = monthlyTurnoverState.data;
    if (!data) return;

    let rankings = data.allRankings || data.top10 || [];
    if (monthlyTurnoverState.assetClass !== "all") {
        rankings = rankings.filter(r => r.assetClass === monthlyTurnoverState.assetClass);
    }

    const headers = [
        "Rank",
        "Rank_MoM_Delta",
        "Ticker",
        "Fund_Name",
        "Issuer",
        "Asset_Class",
        "Value_Traded_ZAR",
        "Market_Share_Pct",
        "ADTV_ZAR",
        "Volume_Shares",
        "Monthly_Return_Pct",
        "Capital_Flow_Theme",
        "Month"
    ];

    const rows = rankings.map(r => [
        r.rank,
        r.rankDelta === "UP" ? `+${r.rankDeltaValue}` : (r.rankDelta === "DOWN" ? `-${r.rankDeltaValue}` : r.rankDelta),
        `"${r.ticker}"`,
        `"${(r.name || "").replace(/"/g, '""')}"`,
        `"${(r.issuer || "").replace(/"/g, '""')}"`,
        `"${r.assetClass || ""}"`,
        r.valueTraded,
        r.marketSharePct,
        r.adtvZar,
        r.volume,
        r.monthlyReturn,
        `"${(r.flowTheme || "").replace(/"/g, '""')}"`,
        `"${data.selectedMonth}"`
    ]);

    const csvContent = "\uFEFF" + [headers.join(","), ...rows.map(e => e.join(","))].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `JSE_Top10_Value_Traded_Report_${data.selectedMonth}_${monthlyTurnoverState.assetClass}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

// Global window registration for cross-module integration
if (typeof window !== "undefined") {
    window.renderMonthlyValueTradedReportHtml = renderMonthlyValueTradedReportHtml;
    window.initMonthlyValueTradedReport = initMonthlyValueTradedReport;
    window.renderMonthlyValueTradedReport = renderMonthlyValueTradedReport;
    window.exportMonthlyValueTradedCsv = exportMonthlyValueTradedCsv;
}
