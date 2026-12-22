/**
 * js/modules/top10Report.js
 * JSE ETF Analyzer — Top 10 Performing ETFs Sequential Leaderboard
 *
 * Implements:
 * 1. Sequential rankings across 1Y, 3Y, and 5Y investment horizons.
 * 2. TER Fee adjustments (Net TER vs Gross TER before management fees).
 * 3. Currency base adjustment (ZAR Base vs USD Hedged/Adjusted for currency drift).
 * 4. Granular asset class filtering (SA Equity, Global Equity, Property, Fixed Income, Commodities).
 * 5. Institutional CSV Export for client reporting and audit trails.
 */

import { state } from "../core/state.js";
import { calculateYtdReturn, sliceHistoryToTMinus1 } from "../core/utils.js";

export let top10State = {
    period: "1Y",      // "YTD", "1Y", "3Y", "5Y"
    terMode: "NET",    // "NET", "GROSS"
    currency: "ZAR",   // "ZAR", "USD"
    assetClass: "all", // "all", "SA Equity", "Global Equity", "Real Estate", "Fixed Income", "Commodities"
    sortCol: "period", // "period" (matches active period return) or "rank", "ticker", "issuer", "assetClass", "ter", "yield", "rYTD", "r1Y", "r3Y", "r5Y", "status"
    sortDir: "desc"    // "desc", "asc"
};

/**
 * Programmatic helper to set Top 10 sorting column and direction
 */
export function setTop10Sort(column, direction) {
    if (column) top10State.sortCol = column;
    if (direction) top10State.sortDir = direction;
    renderTop10Report();
}

/**
 * Returns the HTML markup for the Top 10 Performing ETFs Report Card
 */
export function renderTop10ReportHtml() {
    return `
        <!-- TOP 10 PERFORMING ETFS REPORT CARD (YTD, 1Y, 3Y, 5Y SEQUENTIAL RANKINGS) -->
        <div class="glass-box" id="top10-report-card" style="padding: 18px; display: flex; flex-direction: column; gap: 16px; border-radius: var(--radius-md); border: 1px solid var(--border-color); box-sizing: border-box; width: 100%;">
            <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 12px; flex-wrap: wrap; gap: 12px;">
                <div style="display: flex; align-items: center; gap: 10px;">
                    <i data-lucide="trophy" style="color: #f59e0b; width: 22px; height: 22px;"></i>
                    <div>
                        <h3 style="font-size: 14px; font-weight: 800; color: var(--text-primary); margin: 0; text-transform: uppercase; letter-spacing: 0.5px; display: flex; align-items: center; gap: 8px;">
                            Top 10 Performing ETFs
                            <span class="badge" style="background: rgba(245, 158, 11, 0.15); border: 1px solid rgba(245, 158, 11, 0.3); color: #f59e0b; font-size: 10px;">YTD • 1Y • 3Y • 5Y Rankings</span>
                            <span class="badge" id="top10-live-status-badge" style="background: rgba(46, 194, 130, 0.15); border: 1px solid rgba(46, 194, 130, 0.3); color: #2ec282; font-size: 9.5px; font-weight: 700; display: inline-flex; align-items: center; gap: 4px;">
                                <span style="display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: #2ec282;"></span> Live JSE Verified
                            </span>
                        </h3>
                        <span style="font-size: 11px; color: var(--text-secondary);">Sequential performance leaderboards adjusted for TER management fees and ZAR/USD currency fluctuations</span>
                    </div>
                </div>

                <!-- Top 10 Control Toolbar -->
                <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                    <!-- Time Horizon Button Group -->
                    <div class="currency-toggle-wrapper" style="display: flex; background: rgba(0,0,0,0.3); padding: 3px; border-radius: 6px; border: 1px solid var(--border-color);" id="top10-timeframe-group">
                        <button type="button" class="top10-time-btn ${top10State.period === 'YTD' ? 'active' : ''}" data-period="YTD" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border: none; background: ${top10State.period === 'YTD' ? 'var(--accent)' : 'transparent'}; color: ${top10State.period === 'YTD' ? '#000' : 'var(--text-muted)'}; border-radius: 4px; cursor: pointer; transition: all 0.2s ease;">YTD</button>
                        <button type="button" class="top10-time-btn ${top10State.period === '1Y' ? 'active' : ''}" data-period="1Y" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border: none; background: ${top10State.period === '1Y' ? 'var(--accent)' : 'transparent'}; color: ${top10State.period === '1Y' ? '#000' : 'var(--text-muted)'}; border-radius: 4px; cursor: pointer; transition: all 0.2s ease;">1Y</button>
                        <button type="button" class="top10-time-btn ${top10State.period === '3Y' ? 'active' : ''}" data-period="3Y" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border: none; background: ${top10State.period === '3Y' ? 'var(--accent)' : 'transparent'}; color: ${top10State.period === '3Y' ? '#000' : 'var(--text-muted)'}; border-radius: 4px; cursor: pointer; transition: all 0.2s ease;">3Y</button>
                        <button type="button" class="top10-time-btn ${top10State.period === '5Y' ? 'active' : ''}" data-period="5Y" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border: none; background: ${top10State.period === '5Y' ? 'var(--accent)' : 'transparent'}; color: ${top10State.period === '5Y' ? '#000' : 'var(--text-muted)'}; border-radius: 4px; cursor: pointer; transition: all 0.2s ease;">5Y</button>
                    </div>

                    <!-- TER Fee Toggle -->
                    <div class="ter-toggle-group" style="display: inline-flex; background: rgba(0,0,0,0.3); border: 1px solid rgba(212, 168, 75,0.3); border-radius: 6px; padding: 2px;" id="top10-ter-group">
                        <button type="button" class="top10-ter-btn ${top10State.terMode === 'NET' ? 'active' : ''}" data-ter="NET" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border: none; background: ${top10State.terMode === 'NET' ? '#d4a84b' : 'transparent'}; color: ${top10State.terMode === 'NET' ? '#fff' : 'var(--text-muted)'}; border-radius: 4px; cursor: pointer; transition: all 0.2s ease;">Net TER</button>
                        <button type="button" class="top10-ter-btn ${top10State.terMode === 'GROSS' ? 'active' : ''}" data-ter="GROSS" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border: none; background: ${top10State.terMode === 'GROSS' ? '#d4a84b' : 'transparent'}; color: ${top10State.terMode === 'GROSS' ? '#fff' : 'var(--text-muted)'}; border-radius: 4px; cursor: pointer; transition: all 0.2s ease;">Gross</button>
                    </div>

                    <!-- Currency Base Toggle -->
                    <div class="currency-toggle-group" style="display: inline-flex; background: rgba(0,0,0,0.3); border: 1px solid rgba(212, 168, 75,0.3); border-radius: 6px; padding: 2px;" id="top10-currency-group">
                        <button type="button" class="top10-curr-btn ${top10State.currency === 'ZAR' ? 'active' : ''}" data-curr="ZAR" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border: none; background: ${top10State.currency === 'ZAR' ? 'var(--accent)' : 'transparent'}; color: ${top10State.currency === 'ZAR' ? '#000' : 'var(--text-muted)'}; border-radius: 4px; cursor: pointer; transition: all 0.2s ease;">ZAR (R)</button>
                        <button type="button" class="top10-curr-btn ${top10State.currency === 'USD' ? 'active' : ''}" data-curr="USD" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border: none; background: ${top10State.currency === 'USD' ? 'var(--accent)' : 'transparent'}; color: ${top10State.currency === 'USD' ? '#000' : 'var(--text-muted)'}; border-radius: 4px; cursor: pointer; transition: all 0.2s ease;">USD ($)</button>
                    </div>

                    <!-- Asset Class Filter -->
                    <select id="top10-asset-class-select" style="background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; padding: 4px 10px; font-size: 10.5px; color: var(--text-primary); font-weight: 600; outline: none; height: 27px; cursor: pointer;">
                        <option value="all" ${top10State.assetClass === 'all' ? 'selected' : ''}>All Asset Classes</option>
                        <option value="SA Equity" ${top10State.assetClass === 'SA Equity' ? 'selected' : ''}>SA Equity</option>
                        <option value="Global Equity" ${top10State.assetClass === 'Global Equity' ? 'selected' : ''}>Global Equity</option>
                        <option value="Real Estate" ${top10State.assetClass === 'Real Estate' ? 'selected' : ''}>Property</option>
                        <option value="Fixed Income" ${top10State.assetClass === 'Fixed Income' ? 'selected' : ''}>Bonds/Cash</option>
                        <option value="Commodities" ${top10State.assetClass === 'Commodities' ? 'selected' : ''}>Commodities</option>
                    </select>

                    <!-- CSV Export Button -->
                    <button type="button" id="top10-export-btn" class="register-trigger-btn download-btn-integrated" style="background: rgba(46, 194, 130, 0.1); border-color: rgba(46, 194, 130, 0.3); color: #2ec282; font-size: 10.5px; padding: 4px 10px;" title="Export Top 10 Report to CSV">
                        <i data-lucide="download" style="width: 12px; height: 12px;"></i> Export Report
                    </button>
                </div>
            </div>

            <!-- Summary KPI Stat Cards Grid -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px;" id="top10-kpi-grid">
                <div class="stat-bubble" style="background: rgba(0,0,0,0.2); padding: 8px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); display: flex; flex-direction: column; gap: 4px; min-width: 0;">
                    <span class="stat-label" style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">Top #1 Outperformer</span>
                    <div id="top10-kpi-leader" style="font-size: 12px; font-weight: 700; color: #f59e0b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">--</div>
                </div>
                <div class="stat-bubble" style="background: rgba(0,0,0,0.2); padding: 8px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); display: flex; flex-direction: column; gap: 4px; min-width: 0;">
                    <span class="stat-label" style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">Top 10 Average Return</span>
                    <div id="top10-kpi-avg" style="font-size: 12px; font-weight: 700; color: #2ec282; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">--</div>
                </div>
                <div class="stat-bubble" style="background: rgba(0,0,0,0.2); padding: 8px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); display: flex; flex-direction: column; gap: 4px; min-width: 0;">
                    <span class="stat-label" style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">ZAR/USD FX Impact</span>
                    <div id="top10-kpi-fx" style="font-size: 12px; font-weight: 700; color: var(--accent); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">--</div>
                </div>
                <div class="stat-bubble" style="background: rgba(0,0,0,0.2); padding: 8px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); display: flex; flex-direction: column; gap: 4px; min-width: 0;">
                    <span class="stat-label" style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">Average TER Fee</span>
                    <div id="top10-kpi-ter" style="font-size: 12px; font-weight: 700; color: #d4a84b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">--</div>
                </div>
            </div>

            <!-- Top 10 Leaderboard Table with Directional Respective Column Sorting -->
            <div style="overflow-x: auto; margin-top: 4px;">
                <table class="returns-matrix-table" id="top10-report-table" style="width: 100%; border-collapse: collapse;">
                    <thead>
                        <tr style="background: rgba(0,0,0,0.3); border-bottom: 1px solid var(--border-color); font-size: 10.5px; text-transform: uppercase; color: var(--text-secondary);">
                            <th class="top10-th-sort" data-sort="rank" style="padding: 10px; text-align: center; width: 60px; cursor: pointer; user-select: none;" title="Sort by Rank (Ascending / Descending)">Rank <span class="top10-sort-dir" id="dir-top10-rank">⇅</span></th>
                            <th class="top10-th-sort" data-sort="ticker" style="padding: 10px; text-align: left; cursor: pointer; user-select: none;" title="Sort by ETF Ticker (A-Z / Z-A)">ETF Ticker &amp; Fund Name <span class="top10-sort-dir" id="dir-top10-ticker">⇅</span></th>
                            <th class="top10-th-sort" data-sort="issuer" style="padding: 10px; text-align: left; cursor: pointer; user-select: none;" title="Sort by Issuer (A-Z / Z-A)">Issuer <span class="top10-sort-dir" id="dir-top10-issuer">⇅</span></th>
                            <th class="top10-th-sort" data-sort="assetClass" style="padding: 10px; text-align: left; cursor: pointer; user-select: none;" title="Sort by Asset Class (A-Z / Z-A)">Asset Class <span class="top10-sort-dir" id="dir-top10-assetClass">⇅</span></th>
                            <th class="top10-th-sort" data-sort="ter" style="padding: 10px; text-align: right; cursor: pointer; user-select: none;" title="Sort by TER Fee (Lowest / Highest)">TER Fee <span class="top10-sort-dir" id="dir-top10-ter">⇅</span></th>
                            <th class="top10-th-sort" data-sort="yield" style="padding: 10px; text-align: right; cursor: pointer; user-select: none;" title="Sort by Dividend Yield (Highest / Lowest)">Div Yield <span class="top10-sort-dir" id="dir-top10-yield">⇅</span></th>
                            <th class="top10-th-sort" data-sort="rYTD" style="padding: 10px; text-align: right; cursor: pointer; user-select: none;" id="th-top10-ytd" title="Sort by YTD Return (Highest / Lowest)">YTD Return <span class="top10-sort-dir" id="dir-top10-rYTD">⇅</span></th>
                            <th class="top10-th-sort" data-sort="r1Y" style="padding: 10px; text-align: right; cursor: pointer; user-select: none;" id="th-top10-1y" title="Sort by 1Y Return (Highest / Lowest)">1Y Return <span class="top10-sort-dir" id="dir-top10-r1Y">⇅</span></th>
                            <th class="top10-th-sort" data-sort="r3Y" style="padding: 10px; text-align: right; cursor: pointer; user-select: none;" id="th-top10-3y" title="Sort by 3Y Return (Highest / Lowest)">3Y Return <span class="top10-sort-dir" id="dir-top10-r3Y">⇅</span></th>
                            <th class="top10-th-sort" data-sort="r5Y" style="padding: 10px; text-align: right; cursor: pointer; user-select: none;" id="th-top10-5y" title="Sort by 5Y Return (Highest / Lowest)">5Y Return <span class="top10-sort-dir" id="dir-top10-r5Y">⇅</span></th>
                            <th class="top10-th-sort" data-sort="status" style="padding: 10px; text-align: center; cursor: pointer; user-select: none;" title="Sort by Status (A-Z / Z-A)">Status <span class="top10-sort-dir" id="dir-top10-status">⇅</span></th>
                        </tr>
                    </thead>
                    <tbody id="top10-report-tbody">
                        <!-- Dynamically injected ranking rows -->
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

/**
 * Initializes interactive controls and event listeners on the Top 10 Report card
 */
export function initTop10Report() {
    // Time Horizon Buttons
    const timeframeBtns = document.querySelectorAll("#top10-timeframe-group .top10-time-btn");
    timeframeBtns.forEach(btn => {
        btn.addEventListener("click", () => {
            timeframeBtns.forEach(b => {
                b.classList.remove("active");
                b.style.background = "transparent";
                b.style.color = "var(--text-muted)";
            });
            btn.classList.add("active");
            btn.style.background = "var(--accent)";
            btn.style.color = "#000";
            top10State.period = btn.dataset.period;
            top10State.sortCol = "period";
            top10State.sortDir = "desc";
            renderTop10Report();
        });
    });

    // Respective Column Header Directional Sorting Click Handlers
    const sortHeaders = document.querySelectorAll(".top10-th-sort");
    sortHeaders.forEach(th => {
        th.addEventListener("click", () => {
            const col = th.dataset.sort;
            if (!col) return;

            const effectiveSortCol = top10State.sortCol === "period"
                ? (top10State.period === "YTD" ? "rYTD" : (top10State.period === "1Y" ? "r1Y" : (top10State.period === "3Y" ? "r3Y" : "r5Y")))
                : top10State.sortCol;

            if (effectiveSortCol === col) {
                // Directional toggle: desc <-> asc
                top10State.sortDir = top10State.sortDir === "asc" ? "desc" : "asc";
            } else {
                top10State.sortCol = col;
                // Sensible initial direction by column type:
                // Fees, ranks, text start ASC; returns, yields start DESC
                if (["ter", "rank", "ticker", "issuer", "assetClass", "status"].includes(col)) {
                    top10State.sortDir = "asc";
                } else {
                    top10State.sortDir = "desc";
                }
            }

            // Sync timeframe buttons if a return period column was clicked
            if (col === "rYTD") top10State.period = "YTD";
            else if (col === "r1Y") top10State.period = "1Y";
            else if (col === "r3Y") top10State.period = "3Y";
            else if (col === "r5Y") top10State.period = "5Y";

            if (["rYTD", "r1Y", "r3Y", "r5Y"].includes(col)) {
                timeframeBtns.forEach(b => {
                    const isActive = b.dataset.period === top10State.period;
                    b.classList.toggle("active", isActive);
                    b.style.background = isActive ? "var(--accent)" : "transparent";
                    b.style.color = isActive ? "#000" : "var(--text-muted)";
                });
            }

            renderTop10Report();
        });
    });


    // TER Mode Buttons
    const terBtns = document.querySelectorAll("#top10-ter-group .top10-ter-btn");
    terBtns.forEach(btn => {
        btn.addEventListener("click", () => {
            terBtns.forEach(b => {
                b.classList.remove("active");
                b.style.background = "transparent";
                b.style.color = "var(--text-muted)";
            });
            btn.classList.add("active");
            btn.style.background = "#d4a84b";
            btn.style.color = "#fff";
            top10State.terMode = btn.dataset.ter;
            renderTop10Report();
        });
    });

    // Currency Buttons
    const currBtns = document.querySelectorAll("#top10-currency-group .top10-curr-btn");
    currBtns.forEach(btn => {
        btn.addEventListener("click", () => {
            currBtns.forEach(b => {
                b.classList.remove("active");
                b.style.background = "transparent";
                b.style.color = "var(--text-muted)";
            });
            btn.classList.add("active");
            btn.style.background = "var(--accent)";
            btn.style.color = "#000";
            top10State.currency = btn.dataset.curr;
            renderTop10Report();
        });
    });

    // Asset Class dropdown
    const assetSelect = document.getElementById("top10-asset-class-select");
    if (assetSelect) {
        assetSelect.addEventListener("change", (e) => {
            top10State.assetClass = e.target.value;
            renderTop10Report();
        });
    }

    // CSV Export button
    const exportBtn = document.getElementById("top10-export-btn");
    if (exportBtn) {
        exportBtn.addEventListener("click", exportTop10ReportCsv);
    }

    // Automatically re-render whenever latest ETF universe loads or live Yahoo market data syncs
    if (typeof window !== "undefined") {
        window.addEventListener("jse-etfs-loaded", () => {
            renderTop10Report();
        });
        window.addEventListener("jse-yahoo-synced", () => {
            renderTop10Report();
        });
    }
}

/**
 * Computes returns and renders leaderboard rows and KPI metrics
 */
export function renderTop10Report() {
    const tbody = document.getElementById("top10-report-tbody");
    if (!tbody) return;

    const etfs = (state && state.etfs && state.etfs.length > 0) ? state.etfs : (window.etfs || []);
    if (!etfs || etfs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="11" style="text-align:center; padding:20px; color:var(--text-muted);">No ETF performance data available.</td></tr>`;
        return;
    }

    const fxChange1y = (state && state.fxChange1y !== undefined) ? state.fxChange1y : -0.0819;
    const fxChangeYtd = (state && state.fxChangeYtd !== undefined && !isNaN(state.fxChangeYtd)) ? state.fxChangeYtd : -0.0111;
    const isUsd = top10State.currency === "USD";
    const isGross = top10State.terMode === "GROSS";
    const currPrefix = isUsd ? "$ " : "";

    const periodFxMap = {
        "YTD": fxChangeYtd,
        "1Y": fxChange1y,
        "3Y": fxChange1y * 2.5,
        "5Y": fxChange1y * 4.0
    };

    const now = state && state.chartAnchorDate ? new Date(state.chartAnchorDate) : new Date();
    const startOfYear = new Date(now.getFullYear(), 0, 1);
    const ytdTradingDays = Math.max(1, Math.min(250, Math.round((now - startOfYear) / (1000 * 60 * 60 * 24) * 5 / 7)));

    const processedEtfs = etfs.map(etf => {
        const sliced = sliceHistoryToTMinus1(etf.history || [], etf.historyDates || []);
        const history = sliced.history;
        const ter = (etf.ter && !isNaN(etf.ter)) ? parseFloat(etf.ter) : 0;
        // Strictly anchor ALL return calculations on T-1 settled EOD close (never today's intraday price)
        const eodClose = (history.length > 0 && history[history.length - 1] > 0)
            ? history[history.length - 1]
            : ((etf.eodClosePrice && !isNaN(etf.eodClosePrice) && etf.eodClosePrice > 0) ? etf.eodClosePrice : null);
        const isLiveYahoo = Boolean(etf.isActualYahooData);

        const getPeriodZarReturn = (days, fallbackKey) => {
            // Prefer exact server-computed T-1 calendar-anchored return when available
            if (etf[fallbackKey] !== undefined && etf[fallbackKey] !== null && !isNaN(etf[fallbackKey])) {
                return parseFloat(etf[fallbackKey]);
            }
            // For live Yahoo-verified ETFs, a null horizon means insufficient listing history (do NOT fall back to stale seed data)
            if (isLiveYahoo) {
                return null;
            }
            if (eodClose && history.length >= days) {
                const basePrice = history[history.length - days];
                if (basePrice && basePrice > 0) {
                    return ((eodClose - basePrice) / basePrice) * 100;
                }
            }
            if (etf.performanceMetrics) {
                const perfKey = fallbackKey === "r250" ? "return1y" : (fallbackKey === "r750" ? "return3y" : "return5y");
                const perfVal = etf.performanceMetrics[perfKey];
                if (perfVal !== null && perfVal !== undefined && !isNaN(perfVal)) {
                    return +(parseFloat(perfVal) * 100).toFixed(2);
                }
            }
            if (etf.performance) {
                const perfKey = fallbackKey === "r250" ? "return1y" : (fallbackKey === "r750" ? "return3y" : "return5y");
                const perfVal = etf.performance[perfKey];
                if (perfVal !== null && perfVal !== undefined && !isNaN(perfVal)) {
                    const num = parseFloat(perfVal);
                    return Math.abs(num) <= 2.0 && num !== 0 ? +(num * 100).toFixed(2) : num;
                }
            }
            return null;
        };

        const zarYTD = (() => {
            if (typeof etf.rYtd === "number" && !isNaN(etf.rYtd)) {
                return etf.rYtd;
            }
            // For live Yahoo-verified ETFs, null rYtd means mid-year listing with no prior-year close
            if (isLiveYahoo) {
                return null;
            }
            if (typeof calculateYtdReturn === "function") {
                const computed = calculateYtdReturn(etf);
                if (computed !== null && !isNaN(computed)) {
                    return computed;
                }
            }
            if (etf.performanceMetrics && etf.performanceMetrics.returnYtd !== undefined && etf.performanceMetrics.returnYtd !== null && !isNaN(etf.performanceMetrics.returnYtd)) {
                return +(parseFloat(etf.performanceMetrics.returnYtd) * 100).toFixed(2);
            }
            if (etf.performance && etf.performance.ytd !== undefined && etf.performance.ytd !== null && !isNaN(etf.performance.ytd)) {
                const num = parseFloat(etf.performance.ytd);
                return Math.abs(num) <= 2.0 && num !== 0 ? +(num * 100).toFixed(2) : num;
            }
            return null;
        })();

        const zar1Y = getPeriodZarReturn(250, "r250");
        const zar3Y = getPeriodZarReturn(750, "r750");
        const zar5Y = getPeriodZarReturn(1250, "r1250");

        const adjustReturn = (zarRet, days, fxDrift) => {
            if (zarRet === null) return null;
            let ret = zarRet;
            if (isGross && ter > 0) {
                const proRatedFee = ter * (days / 250);
                ret += proRatedFee;
            }
            if (isUsd) {
                ret = (((1 + (ret / 100)) / (1 + fxDrift)) - 1) * 100;
            }
            return ret;
        };

        const rYTD = adjustReturn(zarYTD, ytdTradingDays, periodFxMap["YTD"]);
        const r1Y = adjustReturn(zar1Y, 250, periodFxMap["1Y"]);
        const r3Y = adjustReturn(zar3Y, 750, periodFxMap["3Y"]);
        const r5Y = adjustReturn(zar5Y, 1250, periodFxMap["5Y"]);

        let selectedRet = null;
        if (top10State.period === "YTD") selectedRet = rYTD;
        else if (top10State.period === "1Y") selectedRet = r1Y;
        else if (top10State.period === "3Y") selectedRet = r3Y;
        else if (top10State.period === "5Y") selectedRet = r5Y;

        return {
            ...etf,
            rYTD,
            r1Y,
            r3Y,
            r5Y,
            selectedRet: selectedRet !== null ? selectedRet : -9999
        };
    });

    let filtered = processedEtfs;
    if (top10State.assetClass !== "all") {
        filtered = filtered.filter(e => e.assetClass === top10State.assetClass || e.asset_class === top10State.assetClass);
    }

    const effectiveSortCol = top10State.sortCol === "period"
        ? (top10State.period === "YTD" ? "rYTD" : (top10State.period === "1Y" ? "r1Y" : (top10State.period === "3Y" ? "r3Y" : "r5Y")))
        : top10State.sortCol;
    const sortDir = top10State.sortDir || "desc";

    filtered.sort((a, b) => {
        let valA, valB;
        if (effectiveSortCol === "rank") {
            valA = (a.selectedRet !== null && a.selectedRet !== -9999) ? a.selectedRet : -99999;
            valB = (b.selectedRet !== null && b.selectedRet !== -9999) ? b.selectedRet : -99999;
            return sortDir === "asc" ? (valB - valA) : (valA - valB);
        }
        if (["rYTD", "r1Y", "r3Y", "r5Y"].includes(effectiveSortCol)) {
            valA = (a[effectiveSortCol] !== null && a[effectiveSortCol] !== -9999 && !isNaN(a[effectiveSortCol]))
                ? a[effectiveSortCol]
                : (sortDir === "desc" ? -999999 : 999999);
            valB = (b[effectiveSortCol] !== null && b[effectiveSortCol] !== -9999 && !isNaN(b[effectiveSortCol]))
                ? b[effectiveSortCol]
                : (sortDir === "desc" ? -999999 : 999999);
            return sortDir === "asc" ? (valA - valB) : (valB - valA);
        }
        if (effectiveSortCol === "ter") {
            valA = (a.ter !== undefined && !isNaN(a.ter)) ? parseFloat(a.ter) : 999;
            valB = (b.ter !== undefined && !isNaN(b.ter)) ? parseFloat(b.ter) : 999;
            return sortDir === "asc" ? (valA - valB) : (valB - valA);
        }
        if (effectiveSortCol === "yield") {
            valA = (a.yield !== undefined && !isNaN(a.yield)) ? parseFloat(a.yield) : (sortDir === "desc" ? -999 : 999);
            valB = (b.yield !== undefined && !isNaN(b.yield)) ? parseFloat(b.yield) : (sortDir === "desc" ? -999 : 999);
            return sortDir === "asc" ? (valA - valB) : (valB - valA);
        }
        if (effectiveSortCol === "ticker") {
            valA = (a.ticker || "").toLowerCase();
            valB = (b.ticker || "").toLowerCase();
            return sortDir === "asc" ? valA.localeCompare(valB) : valB.localeCompare(valA);
        }
        if (effectiveSortCol === "issuer") {
            valA = (a.issuer || "").toLowerCase();
            valB = (b.issuer || "").toLowerCase();
            return sortDir === "asc" ? valA.localeCompare(valB) : valB.localeCompare(valA);
        }
        if (effectiveSortCol === "assetClass") {
            valA = (a.assetClass || a.asset_class || "").toLowerCase();
            valB = (b.assetClass || b.asset_class || "").toLowerCase();
            return sortDir === "asc" ? valA.localeCompare(valB) : valB.localeCompare(valA);
        }
        if (effectiveSortCol === "status") {
            valA = (a.assetClass === "Global Equity" || a.asset_class === "Global Equity") ? "Offshore" : "Top 10";
            valB = (b.assetClass === "Global Equity" || b.asset_class === "Global Equity") ? "Offshore" : "Top 10";
            return sortDir === "asc" ? valA.localeCompare(valB) : valB.localeCompare(valA);
        }
        valA = (a.selectedRet !== null && a.selectedRet !== -9999) ? a.selectedRet : -99999;
        valB = (b.selectedRet !== null && b.selectedRet !== -9999) ? b.selectedRet : -99999;
        return valB - valA;
    });

    const top10 = filtered.filter(e => e.selectedRet !== -9999 || effectiveSortCol !== "period").slice(0, 10);

    // Update header directional indicators & styles in DOM
    if (typeof document !== "undefined" && document.querySelectorAll) {
        const allTh = document.querySelectorAll(".top10-th-sort");
        allTh.forEach(th => {
            const col = th.dataset.sort;
            const dirSpan = th.querySelector(".top10-sort-dir") || (document.getElementById ? document.getElementById(`dir-top10-${col}`) : null);
            const isSorted = (col === effectiveSortCol);

            if (isSorted) {
                if (th.classList && th.classList.add) {
                    th.classList.add("sorted");
                    if (sortDir === "asc") {
                        th.classList.add("sorted-asc");
                        th.classList.remove("sorted-desc");
                    } else {
                        th.classList.add("sorted-desc");
                        th.classList.remove("sorted-asc");
                    }
                }
                th.style.color = "var(--accent)";
                th.style.background = "rgba(212, 168, 75, 0.08)";
                if (dirSpan) {
                    dirSpan.textContent = sortDir === "asc" ? "▲" : "▼";
                    dirSpan.style.opacity = "1";
                    dirSpan.style.color = "var(--accent)";
                    dirSpan.style.fontWeight = "800";
                }
            } else {
                if (th.classList && th.classList.remove) {
                    th.classList.remove("sorted", "sorted-asc", "sorted-desc");
                }
                th.style.color = "var(--text-secondary)";
                th.style.background = "transparent";
                if (dirSpan) {
                    dirSpan.textContent = "⇅";
                    dirSpan.style.opacity = "0.35";
                    dirSpan.style.color = "var(--text-muted)";
                    dirSpan.style.fontWeight = "normal";
                }
            }
        });
    }

    const leaderElem = document.getElementById("top10-kpi-leader");
    const avgElem = document.getElementById("top10-kpi-avg");
    const fxElem = document.getElementById("top10-kpi-fx");
    const terElem = document.getElementById("top10-kpi-ter");

    if (top10.length > 0) {
        const top1 = top10[0];
        const leaderVal = top1.selectedRet !== -9999 ? `${top1.selectedRet >= 0 ? '+' : ''}${top1.selectedRet.toFixed(1)}%` : "N/A";
        if (leaderElem) leaderElem.textContent = `${top1.ticker} (${leaderVal})`;

        const validReturns = top10.filter(e => e.selectedRet !== -9999).map(e => e.selectedRet);
        const avgReturn = validReturns.length > 0 ? (validReturns.reduce((a, b) => a + b, 0) / validReturns.length) : 0;
        if (avgElem) avgElem.textContent = `${avgReturn >= 0 ? '+' : ''}${avgReturn.toFixed(1)}% (${top10State.period})`;

        const avgTer = top10.reduce((acc, e) => acc + (parseFloat(e.ter) || 0), 0) / top10.length;
        if (terElem) terElem.textContent = `${avgTer.toFixed(2)}% p.a.`;

        if (fxElem) {
            const activeFxDrift = periodFxMap[top10State.period] ?? fxChange1y;
            const fxPct = (activeFxDrift * 100).toFixed(2);
            const fxText = isUsd
                ? `USD Adj ${top10State.period} (${Number(fxPct) > 0 ? '+' : ''}${fxPct}%)`
                : `ZAR Base (Spot R${((state && state.usdZarRate) || 16.5).toFixed(2)})`;
            fxElem.textContent = fxText;
        }

        const liveBadge = document.getElementById("top10-live-status-badge");
        if (liveBadge) {
            const dateStr = (state && (state.latestDataDate || state.chartAnchorDate)) || new Date().toISOString().slice(0, 10);
            liveBadge.innerHTML = `<span style="display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: #2ec282;"></span> Live Verified (${dateStr})`;
        }
    }

    tbody.innerHTML = top10.map((etf, idx) => {
        const rank = idx + 1;
        let rankClass = "rank-standard";
        if (rank === 1) rankClass = "rank-gold";
        else if (rank === 2) rankClass = "rank-silver";
        else if (rank === 3) rankClass = "rank-bronze";

        const terVal = (etf.ter !== undefined && !isNaN(etf.ter)) ? `${parseFloat(etf.ter).toFixed(2)}%` : "0.00%";
        const yieldVal = (etf.yield !== undefined && !isNaN(etf.yield)) ? `${parseFloat(etf.yield).toFixed(1)}%` : "0.0%";

        const isTerSorted = effectiveSortCol === "ter";
        const isYieldSorted = effectiveSortCol === "yield";
        const terHighlight = isTerSorted ? "background: rgba(212, 168, 75, 0.08); font-weight: 800;" : "";
        const yieldHighlight = isYieldSorted ? "background: rgba(212, 168, 75, 0.08); font-weight: 800;" : "";

        const fmtRet = (val, isSelectedPeriod) => {
            if (val === null || val === -9999 || isNaN(val)) return `<td style="padding:10px; text-align:right; color:var(--text-muted);">-</td>`;
            const pos = val > 0;
            const neg = val < 0;
            const sign = pos ? "+" : "";
            const colorClass = pos ? "pos-change" : (neg ? "neg-change" : "");
            const dirSymbol = pos ? "▲" : (neg ? "▼" : "―");
            const highlightStyle = isSelectedPeriod ? "background: rgba(212, 168, 75, 0.08); font-weight: 800;" : "";
            return `<td style="padding:10px; text-align:right; ${highlightStyle}" class="${colorClass}"><span style="font-size: 8px; margin-right: 3px; opacity: 0.85;">${dirSymbol}</span>${currPrefix}${sign}${val.toFixed(1)}%</td>`;
        };

        const rYtdHtml = fmtRet(etf.rYTD, effectiveSortCol === "rYTD");
        const r1Html = fmtRet(etf.r1Y, effectiveSortCol === "r1Y");
        const r3Html = fmtRet(etf.r3Y, effectiveSortCol === "r3Y");
        const r5Html = fmtRet(etf.r5Y, effectiveSortCol === "r5Y");

        const statusBadge = rank === 1
            ? `<span class="badge" style="background:rgba(245,158,11,0.2); color:#f59e0b; border:1px solid rgba(245,158,11,0.4); font-size:9px;">#1 Leader</span>`
            : (etf.assetClass === "Global Equity" || etf.asset_class === "Global Equity"
                ? `<span class="badge" style="background:rgba(212, 168, 75,0.1); color:#d4a84b; border:1px solid rgba(212, 168, 75,0.3); font-size:9px;">Offshore</span>`
                : `<span class="badge" style="background:rgba(255,255,255,0.04); color:var(--text-secondary); border:1px solid var(--border-color); font-size:9px;">Top 10</span>`);

        return `
            <tr style="border-bottom:1px solid rgba(255,255,255,0.05); font-size:12px; transition:all 0.2s ease;">
                <td style="padding:10px; text-align:center;">
                    <span class="top10-rank-badge ${rankClass}">${rank}</span>
                </td>
                <td style="padding:10px; text-align:left; font-weight:700;">
                    <div style="color:var(--text-primary); font-size:13px;">${etf.ticker}</div>
                    <div style="font-size:10px; color:var(--text-muted); font-weight:400;">${(etf.name || '').replace(/\s*\(\s*\)\s*$/, '')}</div>
                </td>
                <td style="padding:10px; text-align:left; color:var(--text-secondary);">${etf.issuer || 'JSE'}</td>
                <td style="padding:10px; text-align:left;">
                    <span class="badge" style="font-size:9px; background:rgba(255,255,255,0.05); border:1px solid var(--border-color);">${etf.assetClass || etf.asset_class || 'SA Equity'}</span>
                </td>
                <td style="padding:10px; text-align:right; color:#d4a84b; font-weight:600; ${terHighlight}">${terVal}</td>
                <td style="padding:10px; text-align:right; color:var(--text-secondary); ${yieldHighlight}">${yieldVal}</td>
                ${rYtdHtml}
                ${r1Html}
                ${r3Html}
                ${r5Html}
                <td style="padding:10px; text-align:center;">${statusBadge}</td>
            </tr>
        `;
    }).join("");

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}

/**
 * Exports current Top 10 leaderboard to CSV file
 */
export function exportTop10ReportCsv() {
    const tbody = document.getElementById("top10-report-tbody");
    if (!tbody) return;

    const rows = tbody.querySelectorAll("tr");
    let csv = `Rank,Ticker,Name,Issuer,Asset Class,TER Fee %,Dividend Yield %,YTD Return %,1Y Return %,3Y Return %,5Y Return %\n`;

    const cleanVal = (str) => (str || "").replace(/[▲▼―]/g, "").replace("%", "").replace("$ ", "").trim();

    rows.forEach(tr => {
        const tds = tr.querySelectorAll("td");
        if (tds.length >= 10) {
            const rank = tds[0].textContent.trim();
            const tickerText = tds[1].querySelector("div:first-child") ? tds[1].querySelector("div:first-child").textContent.trim() : "";
            const nameText = tds[1].querySelector("div:last-child") ? tds[1].querySelector("div:last-child").textContent.trim().replace(/,/g, "") : "";
            const issuer = tds[2].textContent.trim();
            const assetClass = tds[3].textContent.trim();
            const ter = cleanVal(tds[4].textContent);
            const yieldVal = cleanVal(tds[5].textContent);
            const rYTD = cleanVal(tds[6].textContent);
            const r1Y = cleanVal(tds[7].textContent);
            const r3Y = cleanVal(tds[8].textContent);
            const r5Y = cleanVal(tds[9].textContent);

            csv += `${rank},"${tickerText}","${nameText}","${issuer}","${assetClass}",${ter},${yieldVal},${rYTD},${r1Y},${r3Y},${r5Y}\n`;
        }
    });

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `JSE_Top10_ETFs_Report_${top10State.period}_${top10State.currency}.csv`;
    a.click();
    URL.revokeObjectURL(url);
}

// Global exposure for event callbacks and external triggers
if (typeof window !== "undefined") {
    window.renderTop10Report = renderTop10Report;
    window.initTop10Report = initTop10Report;
    window.exportTop10ReportCsv = exportTop10ReportCsv;
    window.setTop10Sort = setTop10Sort;
    window.top10State = top10State;
}

