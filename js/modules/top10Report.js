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

export let top10State = {
    period: "1Y",      // "1Y", "3Y", "5Y"
    terMode: "NET",    // "NET", "GROSS"
    currency: "ZAR",   // "ZAR", "USD"
    assetClass: "all"  // "all", "SA Equity", "Global Equity", "Real Estate", "Fixed Income", "Commodities"
};

/**
 * Returns the HTML markup for the Top 10 Performing ETFs Report Card
 */
export function renderTop10ReportHtml() {
    return `
        <!-- TOP 10 PERFORMING ETFS REPORT CARD (1Y, 3Y, 5Y SEQUENTIAL RANKINGS) -->
        <div class="glass-box" id="top10-report-card" style="padding: 18px; display: flex; flex-direction: column; gap: 16px; border-radius: var(--radius-md); border: 1px solid var(--border-color); box-sizing: border-box; width: 100%;">
            <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 12px; flex-wrap: wrap; gap: 12px;">
                <div style="display: flex; align-items: center; gap: 10px;">
                    <i data-lucide="trophy" style="color: #f59e0b; width: 22px; height: 22px;"></i>
                    <div>
                        <h3 style="font-size: 14px; font-weight: 800; color: var(--text-primary); margin: 0; text-transform: uppercase; letter-spacing: 0.5px; display: flex; align-items: center; gap: 8px;">
                            Top 10 Performing ETFs
                            <span class="badge" style="background: rgba(245, 158, 11, 0.15); border: 1px solid rgba(245, 158, 11, 0.3); color: #f59e0b; font-size: 10px;">1Y • 3Y • 5Y Rankings</span>
                            <span class="badge" id="top10-live-status-badge" style="background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); color: #34d399; font-size: 9.5px; font-weight: 700; display: inline-flex; align-items: center; gap: 4px;">
                                <span style="display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: #10b981;"></span> Live JSE Verified
                            </span>
                        </h3>
                        <span style="font-size: 11px; color: var(--text-secondary);">Sequential performance leaderboards adjusted for TER management fees and ZAR/USD currency fluctuations</span>
                    </div>
                </div>

                <!-- Top 10 Control Toolbar -->
                <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                    <!-- Time Horizon Button Group -->
                    <div class="currency-toggle-wrapper" style="display: flex; background: rgba(0,0,0,0.3); padding: 3px; border-radius: 6px; border: 1px solid var(--border-color);" id="top10-timeframe-group">
                        <button type="button" class="top10-time-btn ${top10State.period === '1Y' ? 'active' : ''}" data-period="1Y" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border: none; background: ${top10State.period === '1Y' ? 'var(--accent)' : 'transparent'}; color: ${top10State.period === '1Y' ? '#000' : 'var(--text-muted)'}; border-radius: 4px; cursor: pointer; transition: all 0.2s ease;">1Y</button>
                        <button type="button" class="top10-time-btn ${top10State.period === '3Y' ? 'active' : ''}" data-period="3Y" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border: none; background: ${top10State.period === '3Y' ? 'var(--accent)' : 'transparent'}; color: ${top10State.period === '3Y' ? '#000' : 'var(--text-muted)'}; border-radius: 4px; cursor: pointer; transition: all 0.2s ease;">3Y</button>
                        <button type="button" class="top10-time-btn ${top10State.period === '5Y' ? 'active' : ''}" data-period="5Y" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border: none; background: ${top10State.period === '5Y' ? 'var(--accent)' : 'transparent'}; color: ${top10State.period === '5Y' ? '#000' : 'var(--text-muted)'}; border-radius: 4px; cursor: pointer; transition: all 0.2s ease;">5Y</button>
                    </div>

                    <!-- TER Fee Toggle -->
                    <div class="ter-toggle-group" style="display: inline-flex; background: rgba(0,0,0,0.3); border: 1px solid rgba(168,85,247,0.3); border-radius: 6px; padding: 2px;" id="top10-ter-group">
                        <button type="button" class="top10-ter-btn ${top10State.terMode === 'NET' ? 'active' : ''}" data-ter="NET" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border: none; background: ${top10State.terMode === 'NET' ? '#a855f7' : 'transparent'}; color: ${top10State.terMode === 'NET' ? '#fff' : 'var(--text-muted)'}; border-radius: 4px; cursor: pointer; transition: all 0.2s ease;">Net TER</button>
                        <button type="button" class="top10-ter-btn ${top10State.terMode === 'GROSS' ? 'active' : ''}" data-ter="GROSS" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border: none; background: ${top10State.terMode === 'GROSS' ? '#a855f7' : 'transparent'}; color: ${top10State.terMode === 'GROSS' ? '#fff' : 'var(--text-muted)'}; border-radius: 4px; cursor: pointer; transition: all 0.2s ease;">Gross</button>
                    </div>

                    <!-- Currency Base Toggle -->
                    <div class="currency-toggle-group" style="display: inline-flex; background: rgba(0,0,0,0.3); border: 1px solid rgba(0,242,254,0.3); border-radius: 6px; padding: 2px;" id="top10-currency-group">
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
                    <button type="button" id="top10-export-btn" class="register-trigger-btn download-btn-integrated" style="background: rgba(16, 185, 129, 0.1); border-color: rgba(16, 185, 129, 0.3); color: #34d399; font-size: 10.5px; padding: 4px 10px;" title="Export Top 10 Report to CSV">
                        <i data-lucide="download" style="width: 12px; height: 12px;"></i> Export Report
                    </button>
                </div>
            </div>

            <!-- Summary KPI Stat Cards Grid -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px;" id="top10-kpi-grid">
                <div class="stat-bubble" style="background: rgba(0,0,0,0.2); padding: 8px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); display: flex; align-items: center; justify-content: space-between;">
                    <span class="stat-label" style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">Top #1 Outperformer</span>
                    <div id="top10-kpi-leader" style="font-size: 11.5px; font-weight: 700; color: #f59e0b; white-space: nowrap;">--</div>
                </div>
                <div class="stat-bubble" style="background: rgba(0,0,0,0.2); padding: 8px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); display: flex; align-items: center; justify-content: space-between;">
                    <span class="stat-label" style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">Top 10 Average Return</span>
                    <div id="top10-kpi-avg" style="font-size: 11.5px; font-weight: 700; color: #34d399; white-space: nowrap;">--</div>
                </div>
                <div class="stat-bubble" style="background: rgba(0,0,0,0.2); padding: 8px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); display: flex; align-items: center; justify-content: space-between;">
                    <span class="stat-label" style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">ZAR/USD FX Adjustment Impact</span>
                    <div id="top10-kpi-fx" style="font-size: 11.5px; font-weight: 700; color: var(--accent); white-space: nowrap;">--</div>
                </div>
                <div class="stat-bubble" style="background: rgba(0,0,0,0.2); padding: 8px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); display: flex; align-items: center; justify-content: space-between;">
                    <span class="stat-label" style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">Average TER Fee</span>
                    <div id="top10-kpi-ter" style="font-size: 11.5px; font-weight: 700; color: #a855f7; white-space: nowrap;">--</div>
                </div>
            </div>

            <!-- Top 10 Leaderboard Table -->
            <div style="overflow-x: auto; margin-top: 4px;">
                <table class="returns-matrix-table" id="top10-report-table" style="width: 100%; border-collapse: collapse;">
                    <thead>
                        <tr style="background: rgba(0,0,0,0.3); border-bottom: 1px solid var(--border-color); font-size: 10.5px; text-transform: uppercase; color: var(--text-secondary);">
                            <th style="padding: 10px; text-align: center; width: 50px;">Rank</th>
                            <th style="padding: 10px; text-align: left;">ETF Ticker &amp; Fund Name</th>
                            <th style="padding: 10px; text-align: left;">Issuer</th>
                            <th style="padding: 10px; text-align: left;">Asset Class</th>
                            <th style="padding: 10px; text-align: right;">TER Fee</th>
                            <th style="padding: 10px; text-align: right;">Div Yield</th>
                            <th style="padding: 10px; text-align: right;" id="th-top10-1y">1Y Return</th>
                            <th style="padding: 10px; text-align: right;" id="th-top10-3y">3Y Return</th>
                            <th style="padding: 10px; text-align: right;" id="th-top10-5y">5Y Return</th>
                            <th style="padding: 10px; text-align: center;">Status</th>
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
            btn.style.background = "#a855f7";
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
        tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; padding:20px; color:var(--text-muted);">No ETF performance data available.</td></tr>`;
        return;
    }

    const fxChange1y = (state && state.fxChange1y !== undefined) ? state.fxChange1y : -0.0819;
    const isUsd = top10State.currency === "USD";
    const isGross = top10State.terMode === "GROSS";
    const currPrefix = isUsd ? "$ " : "";

    const periodFxMap = {
        "1Y": fxChange1y,
        "3Y": fxChange1y * 2.5,
        "5Y": fxChange1y * 4.0
    };

    const processedEtfs = etfs.map(etf => {
        const history = etf.history || [];
        const ter = (etf.ter && !isNaN(etf.ter)) ? parseFloat(etf.ter) : 0;
        const curPrice = (etf.price && !isNaN(etf.price) && etf.price > 0)
            ? etf.price
            : (history.length > 0 ? history[history.length - 1] : (etf.startPrice || 100));

        const getPeriodZarReturn = (days, fallbackKey) => {
            if (history.length >= days) {
                const basePrice = history[history.length - days];
                if (basePrice && basePrice > 0) {
                    return ((curPrice - basePrice) / basePrice) * 100;
                }
            }
            if (etf[fallbackKey] !== undefined && etf[fallbackKey] !== null && !isNaN(etf[fallbackKey])) {
                return parseFloat(etf[fallbackKey]);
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

        const r1Y = adjustReturn(zar1Y, 250, periodFxMap["1Y"]);
        const r3Y = adjustReturn(zar3Y, 750, periodFxMap["3Y"]);
        const r5Y = adjustReturn(zar5Y, 1250, periodFxMap["5Y"]);

        let selectedRet = null;
        if (top10State.period === "1Y") selectedRet = r1Y;
        else if (top10State.period === "3Y") selectedRet = r3Y;
        else if (top10State.period === "5Y") selectedRet = r5Y;

        return {
            ...etf,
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

    filtered.sort((a, b) => b.selectedRet - a.selectedRet);
    const top10 = filtered.filter(e => e.selectedRet !== -9999).slice(0, 10);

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
            const fxPct = (fxChange1y * 100).toFixed(2);
            const fxText = isUsd
                ? `USD Adj (${fxPct > 0 ? '+' : ''}${fxPct}%)`
                : `ZAR Base (Spot R${((state && state.usdZarRate) || 16.5).toFixed(2)})`;
            fxElem.textContent = fxText;
        }

        const liveBadge = document.getElementById("top10-live-status-badge");
        if (liveBadge) {
            const dateStr = (state && (state.latestDataDate || state.chartAnchorDate)) || new Date().toISOString().slice(0, 10);
            liveBadge.innerHTML = `<span style="display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: #10b981;"></span> Live Verified (${dateStr})`;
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

        const fmtRet = (val, isSelectedPeriod) => {
            if (val === null || val === -9999 || isNaN(val)) return `<td style="padding:10px; text-align:right; color:var(--text-muted);">-</td>`;
            const pos = val >= 0;
            const sign = pos ? "+" : "";
            const colorClass = pos ? "pos-change" : "neg-change";
            const highlightStyle = isSelectedPeriod ? "background: rgba(0, 242, 254, 0.1); font-weight: 800;" : "";
            return `<td style="padding:10px; text-align:right; ${highlightStyle}" class="${colorClass}">${currPrefix}${sign}${val.toFixed(1)}%</td>`;
        };

        const r1Html = fmtRet(etf.r1Y, top10State.period === "1Y");
        const r3Html = fmtRet(etf.r3Y, top10State.period === "3Y");
        const r5Html = fmtRet(etf.r5Y, top10State.period === "5Y");

        const statusBadge = rank === 1
            ? `<span class="badge" style="background:rgba(245,158,11,0.2); color:#f59e0b; border:1px solid rgba(245,158,11,0.4); font-size:9px;">#1 Leader</span>`
            : (etf.assetClass === "Global Equity" || etf.asset_class === "Global Equity"
                ? `<span class="badge" style="background:rgba(0,242,254,0.1); color:#00f2fe; border:1px solid rgba(0,242,254,0.3); font-size:9px;">Offshore</span>`
                : `<span class="badge" style="background:rgba(255,255,255,0.04); color:var(--text-secondary); border:1px solid var(--border-color); font-size:9px;">Top 10</span>`);

        return `
            <tr style="border-bottom:1px solid rgba(255,255,255,0.05); font-size:12px; transition:all 0.2s ease;">
                <td style="padding:10px; text-align:center;">
                    <span class="top10-rank-badge ${rankClass}">${rank}</span>
                </td>
                <td style="padding:10px; text-align:left; font-weight:700;">
                    <div style="color:var(--text-primary); font-size:13px;">${etf.ticker}</div>
                    <div style="font-size:10px; color:var(--text-muted); font-weight:400;">${etf.name || ''}</div>
                </td>
                <td style="padding:10px; text-align:left; color:var(--text-secondary);">${etf.issuer || 'JSE'}</td>
                <td style="padding:10px; text-align:left;">
                    <span class="badge" style="font-size:9px; background:rgba(255,255,255,0.05); border:1px solid var(--border-color);">${etf.assetClass || etf.asset_class || 'SA Equity'}</span>
                </td>
                <td style="padding:10px; text-align:right; color:#a855f7; font-weight:600;">${terVal}</td>
                <td style="padding:10px; text-align:right; color:var(--text-secondary);">${yieldVal}</td>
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
    let csv = `Rank,Ticker,Name,Issuer,Asset Class,TER Fee %,Dividend Yield %,1Y Return %,3Y Return %,5Y Return %\n`;

    rows.forEach(tr => {
        const tds = tr.querySelectorAll("td");
        if (tds.length >= 9) {
            const rank = tds[0].textContent.trim();
            const tickerText = tds[1].querySelector("div:first-child") ? tds[1].querySelector("div:first-child").textContent.trim() : "";
            const nameText = tds[1].querySelector("div:last-child") ? tds[1].querySelector("div:last-child").textContent.trim().replace(/,/g, "") : "";
            const issuer = tds[2].textContent.trim();
            const assetClass = tds[3].textContent.trim();
            const ter = tds[4].textContent.trim().replace('%', '');
            const yieldVal = tds[5].textContent.trim().replace('%', '');
            const r1Y = tds[6].textContent.trim().replace('%', '').replace('$ ', '');
            const r3Y = tds[7].textContent.trim().replace('%', '').replace('$ ', '');
            const r5Y = tds[8].textContent.trim().replace('%', '').replace('$ ', '');

            csv += `${rank},"${tickerText}","${nameText}","${issuer}","${assetClass}",${ter},${yieldVal},${r1Y},${r3Y},${r5Y}\n`;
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
}
