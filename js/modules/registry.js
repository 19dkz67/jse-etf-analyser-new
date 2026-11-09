/**
 * js/modules/registry.js
 * ETF Registry & Explorer Explorer module: JSE catalog renderers, ISSUER AI ratings analyst,
 * monthly dividend returns heatmaps, and holdings report builders.
 */

import { state, saveCustomAllocations, saveCompareList } from "../core/state.js";
import { ensureEtfHistoryLoaded, isDbAvailable, getSupabaseClient, resetSupabaseClient, markDbOffline } from "../core/db.js";
import { filterPriceOutliers, calculateYtdReturn, generateTradingDates, hexToRgb } from "../core/utils.js";
import { calculateEtfQualityScore, renderQualityScoreBadge } from "./etfQualityScore.js";
import { classifyEtf } from "../core/etfTaxonomy.js";
import { renderEtfDnaComponentHtml } from "./etfDna.js";
import { renderEtfInvestmentThesisHtml } from "./etfThesis.js";
import { renderAlternativeFinderWidget } from "./alternativeFinder.js";
import { renderProvenanceBadgeHtml } from "../core/dataProvenance.js";
import { renderMonthlyValueTradedReportHtml, initMonthlyValueTradedReport } from "./monthlyValueTradedReport.js";

    window.addTickerToCompareAndOpen = function(ticker) {
        if (!window.selectedEtfs || window.selectedEtfs.length === 0) {
            window.selectedEtfs = ["STX40", "SYG500", "GLD"];
        }
        if (!window.selectedEtfs.includes(ticker)) {
            if (window.selectedEtfs.length >= 5) {
                window.selectedEtfs.pop();
            }
            window.selectedEtfs.push(ticker);
        }
        if (typeof saveCompareList === 'function') saveCompareList(window.selectedEtfs);
        if (typeof state !== 'undefined') state.compareList = [...window.selectedEtfs];
        if (typeof showToast === 'function') showToast(`Added ${ticker} to comparison list.`, 'success');
        if (typeof switchTabTo === 'function') {
            switchTabTo('compare');
        } else if (typeof activateTabAndPanel === 'function') {
            history.pushState({ tab: 'compare' }, '', 'compare.html');
            activateTabAndPanel('compare');
        } else {
            window.location.href = 'compare.html';
        }
    };

    window.addTickerToBuilderAndOpen = function(ticker) {
        if (typeof state !== 'undefined') {
            if (!state.customAllocations) state.customAllocations = {};
            if (!state.customAllocations[ticker]) state.customAllocations[ticker] = 10;
            window.customAllocations = { ...state.customAllocations };
        }
        if (typeof saveCustomAllocations === 'function') saveCustomAllocations();
        if (typeof showToast === 'function') showToast(`Added ${ticker} to Portfolio Builder (10% allocation).`, 'success');
        if (typeof switchTabTo === 'function') {
            switchTabTo('portfolios');
        } else if (typeof activateTabAndPanel === 'function') {
            history.pushState({ tab: 'portfolios' }, '', 'portfolios.html');
            activateTabAndPanel('portfolios');
        } else {
            window.location.href = 'portfolios.html';
        }
    };

    let activeClassFilter = "all";
    window.setActiveClassFilter = function(val) {
        activeClassFilter = val;
    };

    function populateIssuerDropdowns() {
        const uniqueIssuers = [...new Set(etfs.map(e => e.issuer).filter(Boolean))].filter(i => i !== "Other");
        uniqueIssuers.sort((a, b) => a.localeCompare(b));

        // 1. ETF Explorer Issuer select
        if (issuerSelect) {
            issuerSelect.innerHTML = '<option value="all">All Issuers</option>';
            uniqueIssuers.forEach(issuer => {
                const opt = document.createElement("option");
                opt.value = issuer;
                opt.textContent = issuer === "10X" ? "10X / CoreShares" : issuer;
                issuerSelect.appendChild(opt);
            });
            const otherOpt = document.createElement("option");
            otherOpt.value = "Other";
            otherOpt.textContent = "Other";
            issuerSelect.appendChild(otherOpt);
        }

        // 2. Custom Portfolio Builder Issuer Filter select
        const builderIssuerFilter = document.getElementById("builder-issuer-filter");
        if (builderIssuerFilter) {
            builderIssuerFilter.innerHTML = '<option value="all">All Issuers</option>';
            uniqueIssuers.forEach(issuer => {
                const opt = document.createElement("option");
                opt.value = issuer;
                opt.textContent = issuer === "10X" ? "10X / CoreShares" : issuer;
                builderIssuerFilter.appendChild(opt);
            });
            const otherOpt = document.createElement("option");
            otherOpt.value = "Other";
            otherOpt.textContent = "Other";
            builderIssuerFilter.appendChild(otherOpt);
        }


        // 4. Markowitz Optimizer Issuer Filter select
        const optIssuerFilter = document.getElementById("opt-issuer-filter");
        if (optIssuerFilter) {
            optIssuerFilter.innerHTML = '<option value="all">All Issuers</option>';
            uniqueIssuers.forEach(issuer => {
                const opt = document.createElement("option");
                opt.value = issuer;
                opt.textContent = issuer === "10X" ? "10X / CoreShares" : issuer;
                optIssuerFilter.appendChild(opt);
            });
            const otherOpt = document.createElement("option");
            otherOpt.value = "Other";
            otherOpt.textContent = "Other";
            optIssuerFilter.appendChild(otherOpt);
        }
    }

    function updateTableRowReturns(row, etf) {
        const cells = row.querySelectorAll("td");
        if (cells.length < 11) return;

        // 1-Mo Return (Index 5)
        if (etf.r30 !== undefined && etf.r30 !== null && !isNaN(etf.r30)) {
            const returnClass = etf.r30 >= 0 ? "pos-change" : "neg-change";
            const sign = etf.r30 >= 0 ? "+" : "";
            cells[5].innerHTML = `<span class="etf-value-cell ${returnClass}">${sign}${etf.r30.toFixed(1)}%</span>`;
        } else {
            cells[5].innerHTML = `<span class="etf-value-cell">-</span>`;
        }

        // 3-Mo Return (Index 6)
        if (etf.r90 !== undefined && etf.r90 !== null && !isNaN(etf.r90)) {
            const returnClass = etf.r90 >= 0 ? "pos-change" : "neg-change";
            const sign = etf.r90 >= 0 ? "+" : "";
            cells[6].innerHTML = `<span class="etf-value-cell ${returnClass}">${sign}${etf.r90.toFixed(1)}%</span>`;
        } else {
            cells[6].innerHTML = `<span class="etf-value-cell">-</span>`;
        }

        // 6-Mo Return (Index 7)
        if (etf.r180 !== undefined && etf.r180 !== null && !isNaN(etf.r180)) {
            const returnClass = etf.r180 >= 0 ? "pos-change" : "neg-change";
            const sign = etf.r180 >= 0 ? "+" : "";
            cells[7].innerHTML = `<span class="etf-value-cell ${returnClass}">${sign}${etf.r180.toFixed(1)}%</span>`;
        } else {
            cells[7].innerHTML = `<span class="etf-value-cell">-</span>`;
        }

        // YTD Return (Index 8)
        if (etf.rYtd !== undefined && etf.rYtd !== null && !isNaN(etf.rYtd)) {
            const returnClass = etf.rYtd >= 0 ? "pos-change" : "neg-change";
            const sign = etf.rYtd >= 0 ? "+" : "";
            cells[8].innerHTML = `<span class="etf-value-cell ${returnClass}">${sign}${etf.rYtd.toFixed(1)}%</span>`;
        } else {
            cells[8].innerHTML = `<span class="etf-value-cell">-</span>`;
        }

        // 1-Yr Return (Index 9)
        if (etf.r250 !== undefined && etf.r250 !== null && !isNaN(etf.r250)) {
            const returnClass = etf.r250 >= 0 ? "pos-change" : "neg-change";
            const sign = etf.r250 >= 0 ? "+" : "";
            cells[9].innerHTML = `<span class="etf-value-cell ${returnClass}">${sign}${etf.r250.toFixed(1)}%</span>`;
        } else {
            cells[9].innerHTML = `<span class="etf-value-cell">-</span>`;
        }
    }

    function renderEtfCards() {
        const query = searchInput ? searchInput.value.toLowerCase() : "";
        const riskVal = (typeof riskSelect !== "undefined" && riskSelect) ? riskSelect.value : "all";
        const issuerVal = (typeof issuerSelect !== "undefined" && issuerSelect) ? issuerSelect.value : "all";
        const sortVal = (typeof sortSelect !== "undefined" && sortSelect) ? sortSelect.value : "ticker-asc";

        // Filter ETFs
        const filtered = etfs.filter(etf => {
            const matchesQuery = etf.ticker.toLowerCase().includes(query) ||
                etf.name.toLowerCase().includes(query) ||
                etf.issuer.toLowerCase().includes(query);
            const matchesClass = activeClassFilter === "all" || etf.assetClass === activeClassFilter;
            const matchesRisk = riskVal === "all" || etf.risk === riskVal;
            const matchesIssuer = issuerVal === "all" || etf.issuer === issuerVal;

            return matchesQuery && matchesClass && matchesRisk && matchesIssuer;
        });

        // Sort ETFs
        filtered.sort((a, b) => {
            if (sortVal === "ticker-asc") return a.ticker.localeCompare(b.ticker);
            if (sortVal === "ticker-desc") return b.ticker.localeCompare(a.ticker);
            if (sortVal === "volume-desc") return (b.volume || 0) - (a.volume || 0);
            if (sortVal === "volume-asc") return (a.volume || 0) - (b.volume || 0);
            if (sortVal === "yield-desc") return b.yield - a.yield;
            if (sortVal === "yield-asc") return a.yield - b.yield;
            if (sortVal === "ter-asc") return a.ter - b.ter;
            if (sortVal === "ter-desc") return b.ter - a.ter;
            if (sortVal === "r30-desc") return (b.r30 ?? -Infinity) - (a.r30 ?? -Infinity);
            if (sortVal === "r30-asc") return (a.r30 ?? -Infinity) - (b.r30 ?? -Infinity);
            if (sortVal === "r90-desc") return (b.r90 ?? -Infinity) - (a.r90 ?? -Infinity);
            if (sortVal === "r90-asc") return (a.r90 ?? -Infinity) - (b.r90 ?? -Infinity);
            if (sortVal === "r180-desc") return (b.r180 ?? -Infinity) - (a.r180 ?? -Infinity);
            if (sortVal === "r180-asc") return (a.r180 ?? -Infinity) - (b.r180 ?? -Infinity);
            if (sortVal === "rYtd-desc") return (b.rYtd ?? -Infinity) - (a.rYtd ?? -Infinity);
            if (sortVal === "rYtd-asc") return (a.rYtd ?? -Infinity) - (b.rYtd ?? -Infinity);
            if (sortVal === "r250-desc") return (b.r250 ?? -Infinity) - (a.r250 ?? -Infinity);
            if (sortVal === "r250-asc") return (a.r250 ?? -Infinity) - (b.r250 ?? -Infinity);
            return 0;
        });

        // Update badge counter
        filteredCount.textContent = `${filtered.length} / ${etfs.length} ETFs`;

        // Update dynamic AI Issuer Rating panel
        updateIssuerAiRatingPanel(issuerVal);

        // Ensure table thead has the correct 13 columns matching the data cells
        if (cardsContainer) {
            const regTable = cardsContainer.closest("table");
            const thead = regTable ? regTable.querySelector("thead") : null;
            if (thead && (!thead.querySelector('[data-sort-key="volume"]') || thead.querySelectorAll("th").length < 13)) {
                thead.innerHTML = `
                    <tr>
                        <th data-sort-key="ticker" style="width: 6%;">Ticker<span class="sort-indicator" style="opacity: 0.3; margin-left: 4px;">↕</span></th>
                        <th data-sort-key="name" style="width: 16%;">Fund Name & Issuer<span class="sort-indicator" style="opacity: 0.3; margin-left: 4px;">↕</span></th>
                        <th style="width: 8.5%;">Asset Class</th>
                        <th data-sort-key="volume" style="width: 7.5%;" title="Average Daily Trading Volume &amp; ZAR Turnover">Daily Vol<span class="sort-indicator" style="opacity: 0.3; margin-left: 4px;">↕</span></th>
                        <th data-sort-key="ter" style="width: 4.5%;" title="Total Expense Ratio — annual cost of holding the fund">TER <span class="help-metric-badge" data-term-id="ter" title="Learn more about TER">?</span><span class="sort-indicator" style="opacity: 0.3; margin-left: 2px;">↕</span></th>
                        <th data-sort-key="yield" style="width: 4.5%;" title="Dividend Yield — annualised income distribution as % of NAV">Div Yield <span class="help-metric-badge" data-term-id="dividend-yield" title="Learn more about Dividend Yield">?</span><span class="sort-indicator" style="opacity: 0.3; margin-left: 2px;">↕</span></th>
                        <th data-sort-key="r30" style="width: 5.5%;" class="col-optional" title="1-Month Price Return">1-Mo<span class="sort-indicator" style="opacity: 0.3; margin-left: 4px;">↕</span></th>
                        <th data-sort-key="r90" style="width: 5.5%;" class="col-optional" title="3-Month Price Return">3-Mo<span class="sort-indicator" style="opacity: 0.3; margin-left: 4px;">↕</span></th>
                        <th data-sort-key="r180" style="width: 5.5%;" class="col-optional" title="6-Month Price Return">6-Mo<span class="sort-indicator" style="opacity: 0.3; margin-left: 4px;">↕</span></th>
                        <th data-sort-key="rYtd" style="width: 5.5%;" class="col-optional" title="Year-to-Date Price Return">YTD<span class="sort-indicator" style="opacity: 0.3; margin-left: 4px;">↕</span></th>
                        <th data-sort-key="r250" style="width: 5.5%;" class="col-optional" title="1-Year Price Return">1-Yr<span class="sort-indicator" style="opacity: 0.3; margin-left: 4px;">↕</span></th>
                        <th data-sort-key="fxImpact" style="width: 14.5%; text-align: center;" class="col-optional" title="USD/ZAR Currency Impact — performance difference between ZAR and USD pricing">FX Impact / USD<span class="sort-indicator" style="opacity: 0.3; margin-left: 4px;">↕</span></th>
                        <th style="width: 6%; text-align: right; padding-right: 8px;">Risk</th>
                    </tr>
                `;
            }
        }

        // Clear and inject HTML
        cardsContainer.innerHTML = "";

        if (filtered.length === 0) {
            cardsContainer.innerHTML = `
                <tr>
                    <td colspan="13" style="text-align: center; padding: 40px 20px;">
                        <div class="empty-sliders-msg" style="display:flex; flex-direction:column; align-items:center; gap:8px; color:var(--text-muted);">
                            <i data-lucide="filter-x" class="empty-icon" style="width:24px; height:24px;"></i>
                            <p style="font-size:12px; margin:0;">No ETFs match your search filters. Try clearing inputs or selecting another asset class.</p>
                        </div>
                    </td>
                </tr>
            `;
            lucide.createIcons();
            renderMonthlyReturnsMatrix([]);
            return;
        }

        const isUsd = state.currencyMode === "USD";
        const isGrossTer = state.terMode === "GROSS";
        const fxChange1y = (state.fxChange1y && !isNaN(state.fxChange1y)) ? state.fxChange1y : -0.0819;
        const fxChangeYtd = (state.fxChangeYtd && !isNaN(state.fxChangeYtd)) ? state.fxChangeYtd : -0.0111;
        const fxChange180d = (state.fxChange180d && !isNaN(state.fxChange180d)) ? state.fxChange180d : -0.0350;
        const fxChange90d = (state.fxChange90d && !isNaN(state.fxChange90d)) ? state.fxChange90d : -0.0150;
        const fxChange30d = (state.fxChange30d && !isNaN(state.fxChange30d)) ? state.fxChange30d : -0.0050;
        const fxRateNow = (state.usdZarRate && !isNaN(state.usdZarRate)) ? state.usdZarRate : 16.6203;

        const getPeriodFx = (days) => {
            if (days <= 25) return fxChange30d;
            if (days <= 70) return fxChange90d;
            if (days <= 130) return fxChange180d;
            if (days <= 200) return fxChangeYtd;
            return fxChange1y;
        };

        filtered.forEach(etf => {
            try {
            const isSelected = selectedEtfs.includes(etf.ticker);
            const isWatched = typeof window.isTickerInWatchlist === "function" && window.isTickerInWatchlist(etf.ticker);
            const row = document.createElement("tr");
            row.className = `${isSelected ? 'selected' : ''} ${isWatched ? 'is-watchlist-item' : ''}`.trim();
            row.dataset.ticker = etf.ticker;

            const terPct = (etf.ter != null && !isNaN(parseFloat(etf.ter))) ? parseFloat(etf.ter) : 0;
            const etfYield = (etf.yield != null && !isNaN(parseFloat(etf.yield)) && parseFloat(etf.yield) > 0)
                ? parseFloat(etf.yield)
                : (etf.dividendYield != null && !isNaN(parseFloat(etf.dividendYield)))
                    ? parseFloat(etf.dividendYield)
                    : (etf.yield != null && !isNaN(parseFloat(etf.yield)))
                        ? parseFloat(etf.yield)
                        : 0;

            // Helper to calculate currency converted & TER fee adjusted return %
            const calcReturn = (zarRet, periodDays = 250) => {
                if (zarRet === undefined || zarRet === null || isNaN(zarRet)) return null;
                
                let baseRet = zarRet;
                if (isGrossTer && terPct > 0) {
                    const proRatedFee = terPct * (periodDays / 250);
                    baseRet = zarRet + proRatedFee;
                }

                if (!isUsd) return baseRet;
                const periodFx = getPeriodFx(periodDays);
                return (((1 + (baseRet / 100)) / (1 + periodFx)) - 1) * 100;
            };

            const r30Val = calcReturn(etf.r30, 21);
            const r90Val = calcReturn(etf.r90, 63);
            const r180Val = calcReturn(etf.r180, 126);
            const rYtdVal = calcReturn(etf.rYtd, 140);
            const r250Val = calcReturn(etf.r250, 250);

            const prefix = isUsd ? "$ " : "";

            let monthlyReturnHtml = `<span class="etf-value-cell">-</span>`;
            if (r30Val !== null) {
                const returnClass = r30Val >= 0 ? "pos-change" : "neg-change";
                const sign = r30Val >= 0 ? "+" : "";
                monthlyReturnHtml = `<span class="etf-value-cell ${returnClass}">${prefix}${sign}${r30Val.toFixed(1)}%</span>`;
            }

            let threeMonthReturnHtml = `<span class="etf-value-cell">-</span>`;
            if (r90Val !== null) {
                const returnClass = r90Val >= 0 ? "pos-change" : "neg-change";
                const sign = r90Val >= 0 ? "+" : "";
                threeMonthReturnHtml = `<span class="etf-value-cell ${returnClass}">${prefix}${sign}${r90Val.toFixed(1)}%</span>`;
            }

            let sixMonthReturnHtml = `<span class="etf-value-cell">-</span>`;
            if (r180Val !== null) {
                const returnClass = r180Val >= 0 ? "pos-change" : "neg-change";
                const sign = r180Val >= 0 ? "+" : "";
                sixMonthReturnHtml = `<span class="etf-value-cell ${returnClass}">${prefix}${sign}${r180Val.toFixed(1)}%</span>`;
            }

            let ytdReturnHtml = `<span class="etf-value-cell">-</span>`;
            if (rYtdVal !== null) {
                const returnClass = rYtdVal >= 0 ? "pos-change" : "neg-change";
                const sign = rYtdVal >= 0 ? "+" : "";
                ytdReturnHtml = `<span class="etf-value-cell ${returnClass}">${prefix}${sign}${rYtdVal.toFixed(1)}%</span>`;
            }

            let yearlyReturnHtml = `<span class="etf-value-cell">-</span>`;
            if (r250Val !== null) {
                const returnClass = r250Val >= 0 ? "pos-change" : "neg-change";
                const sign = r250Val >= 0 ? "+" : "";
                yearlyReturnHtml = `<span class="etf-value-cell ${returnClass}">${prefix}${sign}${r250Val.toFixed(1)}%</span>`;
            }

            // Calculate 1Y FX Impact badge (accounting for TER Net/Gross setting)
            const terAdj1y = (isGrossTer && terPct > 0) ? terPct : 0;
            const r250Zar = (etf.r250 ?? 0) + terAdj1y;
            const r250Usd = (((1 + (r250Zar / 100)) / (1 + fxChange1y)) - 1) * 100;
            const fxDiff = r250Usd - r250Zar;

            let fxCellHtml = "";
            if (!isUsd) {
                // ZAR Mode: show USD return and FX drag/tailwind difference
                const bg = r250Usd >= 0 ? "rgba(16, 185, 129, 0.12)" : "rgba(239, 68, 68, 0.12)";
                const color = r250Usd >= 0 ? "#34d399" : "#ef4444";
                const border = r250Usd >= 0 ? "rgba(16, 185, 129, 0.3)" : "rgba(239, 68, 68, 0.3)";
                const sign = r250Usd >= 0 ? "+" : "";
                const diffSign = fxDiff >= 0 ? "+" : "";
                fxCellHtml = `<span class="badge" style="background:${bg}; color:${color}; border:1px solid ${border}; font-size:10px; font-weight:700; white-space:nowrap;" title="1-Yr USD Return: ${sign}${r250Usd.toFixed(1)}% (FX difference: ${diffSign}${fxDiff.toFixed(1)}%)">USD: ${sign}${r250Usd.toFixed(1)}% (${diffSign}${fxDiff.toFixed(1)}%)</span>`;
            } else {
                // USD Mode: show ZAR return and FX difference
                const bg = r250Zar >= 0 ? "rgba(0, 242, 254, 0.12)" : "rgba(239, 68, 68, 0.12)";
                const color = r250Zar >= 0 ? "#00f2fe" : "#ef4444";
                const border = r250Zar >= 0 ? "rgba(0, 242, 254, 0.3)" : "rgba(239, 68, 68, 0.3)";
                const sign = r250Zar >= 0 ? "+" : "";
                const diffSign = (-fxDiff) >= 0 ? "+" : "";
                fxCellHtml = `<span class="badge" style="background:${bg}; color:${color}; border:1px solid ${border}; font-size:10px; font-weight:700; white-space:nowrap;" title="1-Yr ZAR Return: ${sign}${r250Zar.toFixed(1)}% (FX difference: ${diffSign}${(-fxDiff).toFixed(1)}%)">ZAR: ${sign}${r250Zar.toFixed(1)}% (${diffSign}${(-fxDiff).toFixed(1)}%)</span>`;
            }

            // Mapping asset class badges
            let badgeClass = "badge-other";
            if (etf.assetClass === "SA Equity") badgeClass = "badge-sa";
            else if (etf.assetClass === "Global Equity") badgeClass = "badge-global";
            else if (etf.assetClass === "Fixed Income") badgeClass = "badge-bonds";
            else if (etf.assetClass === "Commodities") badgeClass = "badge-commodities";
            else if (etf.assetClass === "Real Estate") badgeClass = "badge-property";

            const starFill = isWatched ? "#f59e0b" : "none";
            const starColor = isWatched ? "#f59e0b" : "var(--text-muted)";
            const starTitle = isWatched ? "Remove from Watchlist" : "Add to Watchlist";
            const qScore = calculateEtfQualityScore(etf);
            let tickerCellHtml = `
                <div style="display: inline-flex; align-items: center; gap: 6px;">
                    <button type="button" class="btn-watchlist-toggle ${isWatched ? 'is-watching' : ''}" data-watchlist-ticker="${etf.ticker}" title="${starTitle}" onclick="event.stopPropagation(); window.toggleWatchlist && window.toggleWatchlist('${etf.ticker}');">
                        <i data-lucide="star" style="width: 13px; height: 13px; fill: ${starFill}; color: ${starColor};"></i>
                    </button>
                    <span class="etf-ticker-cell">${etf.ticker}</span>
                    ${renderQualityScoreBadge(qScore, etf.ticker)}
                    ${isWatched ? '<span class="watchlist-tag" title="In your Watchlist"><i data-lucide="star" style="width:9px;height:9px;fill:#f59e0b;color:#f59e0b;"></i> Saved</span>' : ''}
                </div>
            `;

            const fmtVol = (typeof window.formatVolume === "function") ? window.formatVolume(etf.volume || etf.dailyVolume) : (etf.volume || 0).toLocaleString("en-ZA");
            const fmtVolZar = (typeof window.formatVolumeZar === "function") ? window.formatVolumeZar(etf.dailyVolumeZar || etf.adtvZar) : `R ${(etf.dailyVolumeZar || 0).toLocaleString("en-ZA")}`;

            row.innerHTML = `
                <td>${tickerCellHtml}</td>
                <td>
                    <div class="etf-name-issuer-cell">
                        <span class="etf-name-cell">${etf.name}</span>
                        <span class="etf-issuer-cell">${etf.issuer}</span>
                    </div>
                </td>
                <td><span class="badge ${badgeClass}">${etf.assetClass}</span></td>
                <td title="Average Daily Volume: ${(etf.volume || 0).toLocaleString('en-ZA')} shares (Turnover: ${fmtVolZar})">
                    <span class="etf-value-cell" style="font-weight: 700; color: #38bdf8;">${fmtVol}</span>
                    <span style="display:block; font-size:9px; color:var(--text-muted); line-height: 1.1;">${fmtVolZar}</span>
                </td>
                <td><span class="etf-value-cell">${terPct.toFixed(2)}%</span></td>
                <td><span class="etf-value-cell">${etfYield.toFixed(1)}%</span></td>
                <td class="col-optional">${monthlyReturnHtml}</td>
                <td class="col-optional">${threeMonthReturnHtml}</td>
                <td class="col-optional">${sixMonthReturnHtml}</td>
                <td class="col-optional">${ytdReturnHtml}</td>
                <td class="col-optional">${yearlyReturnHtml}</td>
                <td class="col-optional" style="text-align: center;">${fxCellHtml}</td>
                <td style="text-align: right; padding-right: 8px;"><span class="risk-badge risk-${(etf.risk || 'medium').toLowerCase()}">${etf.risk || 'N/A'}</span></td>
            `;

            // Attach row click toggle and details loading
            row.addEventListener("click", async () => {
                // Mark this row as active-detail and clear previous
                document.querySelectorAll(".etf-registry-table tbody tr.detail-active").forEach(r => r.classList.remove("detail-active"));
                row.classList.add("detail-active");
                activeDetailTicker = etf.ticker;
                window.activeDetailTicker = etf.ticker;
                if (typeof state !== "undefined" && state) state.activeDetailTicker = etf.ticker;

                // Render details immediately with available data (zero delay)
                if (typeof detailsPlaceholder !== "undefined" && detailsPlaceholder) detailsPlaceholder.classList.add("hide");
                if (detailsSkeleton) detailsSkeleton.classList.add("hide");
                if (typeof detailsContent !== "undefined" && detailsContent) detailsContent.classList.remove("hide");

                toggleEtfSelection(etf.ticker);
                showEtfDetails(etf.ticker, false);

                // Fetch latest price history from Supabase in background
                if (etf.needsDbHistoryFetch) {
                    try {
                        await ensureEtfHistoryLoaded(etf.ticker);
                        updateTableRowReturns(row, etf);
                        if (activeDetailTicker === etf.ticker) {
                            showEtfDetails(etf.ticker, false);
                        }
                    } catch (err) {
                        console.warn('[registry] Background history fetch notice:', err);
                    }
                }
            });

            cardsContainer.appendChild(row);

            // Restore detail-active highlight if this row's ETF is currently open
            if (activeDetailTicker && etf.ticker === activeDetailTicker) {
                row.classList.add("detail-active");
            }
            } catch(rowErr) {
                console.warn('[registry] Row render error for ETF', etf && etf.ticker, rowErr);
            }
        });

        // Dynamically update the monthly performance returns matrix for the filtered ETFs
        renderMonthlyReturnsMatrix(filtered);
    }

    // --- ETF PERFORMANCE PULSE GRID ENGINE ---
    let pulseState = { period: 12, sort: "1y", lastFilteredEtfs: [] };

    export function initExplorerViewSwitcher() {
        const btnDir = document.getElementById("btn-view-directory");
        const btnPulse = document.getElementById("btn-view-pulse");
        const workspaceGrid = document.getElementById("explorer-workspace-grid");
        const pulsePanel = document.getElementById("registry-returns-panel");
        const viewHint = document.getElementById("explorer-view-mode-hint");
        if (!btnDir || !btnPulse) return;

        // Ensure 3rd button (Top 10 Value Traded) exists in the view switcher
        const segmentedGroup = btnDir.parentElement;
        let btnTurnover = document.getElementById("btn-view-turnover-flows");
        if (!btnTurnover && segmentedGroup) {
            btnTurnover = document.createElement("button");
            btnTurnover.type = "button";
            btnTurnover.id = "btn-view-turnover-flows";
            btnTurnover.className = "explorer-view-btn";
            btnTurnover.style.cssText = "padding: 5px 13px; font-size: 11px; font-weight: 700; border-radius: 4px; border: none; background: transparent; color: var(--text-muted); cursor: pointer; display: flex; align-items: center; gap: 6px; transition: all 0.2s;";
            btnTurnover.innerHTML = `<i data-lucide="flame" style="width: 13px; height: 13px;"></i> Top 10 Value Traded`;
            segmentedGroup.appendChild(btnTurnover);
            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
        }

        // Ensure dedicated turnover panel container exists
        let turnoverPanel = document.getElementById("registry-turnover-panel");
        if (!turnoverPanel && pulsePanel && pulsePanel.parentNode) {
            turnoverPanel = document.createElement("div");
            turnoverPanel.id = "registry-turnover-panel";
            turnoverPanel.style.display = "none";
            turnoverPanel.style.marginTop = "12px";
            if (typeof renderMonthlyValueTradedReportHtml === "function") {
                turnoverPanel.innerHTML = renderMonthlyValueTradedReportHtml();
            }
            pulsePanel.parentNode.insertBefore(turnoverPanel, pulsePanel.nextSibling);
        }

        btnDir.onclick = () => {
            btnDir.classList.add("active");
            btnDir.style.background = "var(--accent)";
            btnDir.style.color = "#000";
            btnPulse.classList.remove("active");
            btnPulse.style.background = "transparent";
            btnPulse.style.color = "var(--text-muted)";
            if (btnTurnover) {
                btnTurnover.classList.remove("active");
                btnTurnover.style.background = "transparent";
                btnTurnover.style.color = "var(--text-muted)";
            }
            if (workspaceGrid) workspaceGrid.style.display = "";
            if (pulsePanel) pulsePanel.style.display = "none";
            if (turnoverPanel) turnoverPanel.style.display = "none";
            if (viewHint) viewHint.textContent = "Showing constituent ETF registry & fundamentals table";
        };

        btnPulse.onclick = () => {
            btnPulse.classList.add("active");
            btnPulse.style.background = "var(--accent)";
            btnPulse.style.color = "#000";
            btnDir.classList.remove("active");
            btnDir.style.background = "transparent";
            btnDir.style.color = "var(--text-muted)";
            if (btnTurnover) {
                btnTurnover.classList.remove("active");
                btnTurnover.style.background = "transparent";
                btnTurnover.style.color = "var(--text-muted)";
            }
            if (workspaceGrid) workspaceGrid.style.display = "none";
            if (pulsePanel) pulsePanel.style.display = "block";
            if (turnoverPanel) turnoverPanel.style.display = "none";
            if (viewHint) viewHint.textContent = "Interactive return heatmap & momentum matrix (filtered by asset class)";
            if (typeof renderMonthlyReturnsMatrix === "function") {
                renderMonthlyReturnsMatrix(pulseState.lastFilteredEtfs);
            }
            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
        };

        if (btnTurnover) {
            btnTurnover.onclick = () => {
                btnTurnover.classList.add("active");
                btnTurnover.style.background = "var(--accent)";
                btnTurnover.style.color = "#000";
                btnDir.classList.remove("active");
                btnDir.style.background = "transparent";
                btnDir.style.color = "var(--text-muted)";
                btnPulse.classList.remove("active");
                btnPulse.style.background = "transparent";
                btnPulse.style.color = "var(--text-muted)";

                if (workspaceGrid) workspaceGrid.style.display = "none";
                if (pulsePanel) pulsePanel.style.display = "none";
                if (turnoverPanel) turnoverPanel.style.display = "block";
                if (viewHint) viewHint.textContent = "Monthly institutional liquidity, trading turnover & capital flows";
                if (typeof window.initMonthlyValueTradedReport === "function") {
                    window.initMonthlyValueTradedReport();
                }
                if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
            };
        }
    }
    if (typeof window !== "undefined") window.initExplorerViewSwitcher = initExplorerViewSwitcher;

    function renderMonthlyReturnsMatrix(filteredEtfs) {
        const matrixTable = document.getElementById("returns-matrix-table");
        const badge = document.getElementById("returns-filtered-badge");
        if (!matrixTable) return;

        initExplorerViewSwitcher();

        pulseState.lastFilteredEtfs = filteredEtfs || [];

        if (badge) {
            badge.textContent = activeClassFilter === "all" ? "All Asset Classes" : activeClassFilter;
        }

        // Wire period buttons (idempotent — safe to call multiple times)
        document.querySelectorAll(".pulse-period-btn").forEach(btn => {
            btn.onclick = () => {
                document.querySelectorAll(".pulse-period-btn").forEach(b => {
                    b.style.background = "transparent"; b.style.color = "var(--text-muted)";
                });
                btn.style.background = "var(--accent)"; btn.style.color = "#000";
                pulseState.period = parseInt(btn.dataset.period);
                _renderPulseGrid();
            };
        });

        // Wire sort dropdown
        const sortSel = document.getElementById("pulse-sort-select");
        if (sortSel) sortSel.onchange = (e) => { pulseState.sort = e.target.value; _renderPulseGrid(); };

        _renderPulseGrid();
    }

    function _renderPulseGrid() {
        const matrixTable = document.getElementById("returns-matrix-table");
        if (!matrixTable) return;

        const filteredEtfs = pulseState.lastFilteredEtfs;
        const nMonths = pulseState.period; // 3, 6, or 12

        if (!filteredEtfs || filteredEtfs.length === 0) {
            matrixTable.innerHTML = `
                <tr>
                    <td colspan="16" style="padding: 30px; text-align: center; color: var(--text-muted); font-size: 11px;">
                        <i data-lucide="filter-x" style="width: 22px; height: 22px; display: block; margin: 0 auto 8px; stroke-width: 1.5; color: var(--text-muted);"></i>
                        No ETF data matches the current filters. Select an asset class above.
                    </td>
                </tr>
            `;
            if (window.lucide) lucide.createIcons();
            return;
        }

        // Build trailing month labels
        function getTrailingMonthLabels(n) {
            const labels = [];
            const now = new Date();
            const anchor = new Date(now.getFullYear(), now.getMonth() - 1, 1);
            for (let i = n - 1; i >= 0; i--) {
                const d = new Date(anchor.getFullYear(), anchor.getMonth() - i, 1);
                labels.push(d.toLocaleString('en-US', { month: 'short' }) + " '" + d.getFullYear().toString().slice(-2));
            }
            return labels;
        }

        const headerLabels = getTrailingMonthLabels(nMonths);

        // Pre-process ETFs — compute monthly returns and metadata
        // Gracefully support 250-day standard trading year histories and shorter IPOs without dropping them
        const processed = filteredEtfs.map(etf => {
            const prices = etf.history || [];
            if (prices.length < 10) return null; // Only exclude empty series
            const L = prices.length;
            const daysPerMonth = L >= 240 ? 20.8 : Math.max(1, L / nMonths);

            const monthReturns = headerLabels.map((_, idx) => {
                const reverseIdx = (nMonths - 1) - idx;
                const start = Math.max(0, Math.round(L - 1 - (reverseIdx + 1) * daysPerMonth));
                const end   = Math.max(0, Math.round(L - 1 - reverseIdx * daysPerMonth));
                // Skip slots where no history is available
                if (start >= end) return null;
                const sp = prices[start];
                const ep = prices[end];
                if (!sp || sp <= 0 || !ep || ep <= 0) return null;
                const ret = ((ep - sp) / sp) * 100;
                return (isFinite(ret) && !isNaN(ret)) ? ret : null;
            });

            const yRet = (typeof etf.r250 === 'number' && !isNaN(etf.r250))
                ? etf.r250
                : (prices.length >= 200 ? parseFloat(((prices[L - 1] - prices[0]) / prices[0] * 100).toFixed(2)) : null);

            // Calculate green streak (consecutive positive months from most recent)
            let greenStreak = 0;
            for (let i = monthReturns.length - 1; i >= 0; i--) {
                if (monthReturns[i] !== null && monthReturns[i] > 0) greenStreak++;
                else break;
            }

            return { etf, monthReturns, yRet, greenStreak };
        }).filter(Boolean);

        // Sort
        let sorted = [...processed];
        if (pulseState.sort === "1y") sorted.sort((a, b) => (b.yRet ?? -999) - (a.yRet ?? -999));
        else if (pulseState.sort === "worst") sorted.sort((a, b) => (a.yRet ?? 999) - (b.yRet ?? 999));
        else if (pulseState.sort === "streak") sorted.sort((a, b) => b.greenStreak - a.greenStreak);
        else if (pulseState.sort === "name") sorted.sort((a, b) => a.etf.ticker.localeCompare(b.etf.ticker));

        const curSelectedTicker = (window.activeDetailTicker || (typeof activeDetailTicker !== 'undefined' ? activeDetailTicker : null) || (state && state.activeDetailTicker) || '').toUpperCase().trim();
        const spotlightItem = sorted.find(s => s.etf.ticker.toUpperCase() === curSelectedTicker);

        let spotlightBannerHtml = "";
        if (spotlightItem) {
            const spEtf = spotlightItem.etf;
            const spSign = spotlightItem.yRet >= 0 ? "+" : "";
            const spColor = spotlightItem.yRet >= 0 ? "#34d399" : "#f87171";
            spotlightBannerHtml = `
                <div style="margin-bottom: 12px; padding: 10px 14px; background: rgba(0, 242, 254, 0.05); border: 1px solid rgba(0, 242, 254, 0.25); border-radius: var(--radius-sm); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <span style="font-size: 10px; font-weight: 800; color: #000; background: var(--accent); padding: 3px 8px; border-radius: 4px; text-transform: uppercase; letter-spacing: 0.5px;">Active Fund</span>
                        <span style="font-size: 13px; font-weight: 800; color: var(--text-primary);">[${spEtf.ticker}] ${spEtf.name}</span>
                        <span style="font-size: 11px; font-weight: 700; color: ${spColor};">${spSign}${(spotlightItem.yRet ?? 0).toFixed(1)}% (1Y)</span>
                        ${spotlightItem.greenStreak >= 2 ? `<span style="font-size: 10px; font-weight: 700; color: #f59e0b; background: rgba(245,158,11,0.12); padding: 2px 6px; border-radius: 4px; border: 1px solid rgba(245,158,11,0.25);">🔥 ${spotlightItem.greenStreak}M Streak</span>` : ''}
                    </div>
                    <button type="button" onclick="const btnD = document.getElementById('btn-view-directory'); if(btnD) btnD.click(); if(window.showEtfDetails) window.showEtfDetails('${spEtf.ticker}', true);" style="font-size: 10.5px; font-weight: 700; padding: 4px 10px; border-radius: 4px; background: rgba(0, 242, 254, 0.12); border: 1px solid rgba(0, 242, 254, 0.3); color: var(--accent); cursor: pointer; display: flex; align-items: center; gap: 4px;">
                        <i data-lucide="layout-grid" style="width: 12px; height: 12px;"></i> View Full Tearsheet
                    </button>
                </div>
            `;
        }

        // Build HTML
        let headerHtml = `<thead>
            <tr style="background: rgba(0,0,0,0.3);">
                <th style="text-align:left; padding: 6px 8px; color: var(--text-muted); font-size: 9px; font-weight: 700; text-transform: uppercase; white-space: nowrap; min-width: 54px; border-bottom: 1px solid var(--border-color);">Ticker</th>
                <th style="text-align:left; padding: 6px 8px; color: var(--text-muted); font-size: 9px; font-weight: 700; text-transform: uppercase; min-width: 90px; border-bottom: 1px solid var(--border-color);">Fund</th>
                <th style="padding: 6px 5px; color: var(--accent); font-size: 9px; font-weight: 800; text-transform: uppercase; text-align: center; min-width: 58px; border-bottom: 1px solid var(--border-color); border-right: 2px solid rgba(0,242,254,0.2);">1-Yr</th>`;
        headerLabels.forEach(label => {
            headerHtml += `<th style="padding: 6px 3px; color: var(--text-muted); font-size: 8.5px; font-weight: 600; text-transform: uppercase; text-align: center; min-width: 46px; border-bottom: 1px solid var(--border-color); white-space: nowrap;">${label}</th>`;
        });
        headerHtml += `</tr></thead><tbody>`;

        let rowsHtml = "";
        sorted.forEach((item, rowIdx) => {
            const { etf, monthReturns, yRet, greenStreak } = item;
            const animDelay = Math.min(rowIdx * 25, 500);

            const isSelected = curSelectedTicker && (etf.ticker.toUpperCase() === curSelectedTicker);
            const rowBg = isSelected ? "rgba(0,242,254,0.08)" : "transparent";
            const rowBorder = isSelected ? "border-left: 3px solid var(--accent);" : "";
            const selectedBadge = isSelected ? `<span style="font-size:7.5px; font-weight:800; color:var(--accent); background:rgba(0,242,254,0.15); border:1px solid rgba(0,242,254,0.3); border-radius:3px; padding:1px 4px; margin-left:3px; text-transform:uppercase;">Selected</span>` : "";

            // 1-Year cell
            const fmtYCell = (val) => {
                if (val === null) return `<td style="padding: 5px 3px; border-right: 2px solid rgba(0,242,254,0.2);"><div style="padding:5px 4px; border-radius:5px; text-align:center; font-size:9px; color:var(--text-muted); background:rgba(255,255,255,0.03);">—</div></td>`;
                const pos = val >= 0;
                const intensity = Math.min(1, Math.abs(val) / 20);
                const bg = pos
                    ? `rgba(16,185,129,${0.08 + intensity * 0.32})`
                    : `rgba(239,68,68,${0.08 + intensity * 0.32})`;
                const border = pos ? `rgba(16,185,129,${0.2 + intensity * 0.3})` : `rgba(239,68,68,${0.2 + intensity * 0.3})`;
                const color = pos ? "#34d399" : "#f87171";
                const glow = pos ? `0 0 8px rgba(16,185,129,${0.1 + intensity * 0.25})` : `0 0 8px rgba(239,68,68,${0.1 + intensity * 0.25})`;
                const sign = pos ? "+" : "";
                return `<td style="padding: 5px 3px; border-right: 2px solid rgba(0,242,254,0.2);">
                    <div style="padding:5px 4px; border-radius:5px; text-align:center; font-size:9.5px; font-weight:800; color:${color}; background:${bg}; border:1px solid ${border}; box-shadow:${glow}; cursor:pointer; transition:filter 0.15s;" title="1-Year Return: ${sign}${val.toFixed(1)}%"
                         onmouseover="this.style.filter='brightness(1.25)'" onmouseout="this.style.filter='none'">
                        ${sign}${val.toFixed(1)}%
                    </div>
                </td>`;
            };

            // Monthly cell factory
            const fmtCell = (val, label) => {
                if (val === null || val === undefined) return `<td style="padding: 3px 2px;"><div style="padding:5px 3px; border-radius:4px; text-align:center; font-size:8.5px; color:var(--text-muted); background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.04);">—</div></td>`;
                if (val === 0) return `<td style="padding: 3px 2px;"><div style="padding:5px 3px; border-radius:4px; text-align:center; font-size:8.5px; font-weight:600; color:var(--text-muted); background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.06); cursor:help;" title="${etf.ticker} · ${label}&#10;Monthly Return: 0.00%">0.0%</div></td>`;
                const pos = val > 0;
                const intensity = Math.min(1, Math.abs(val) / 10);
                const bg = pos ? `rgba(16,185,129,${0.05 + intensity * 0.3})` : `rgba(239,68,68,${0.05 + intensity * 0.3})`;
                const border = pos ? `rgba(16,185,129,${0.15 + intensity * 0.25})` : `rgba(239,68,68,${0.15 + intensity * 0.25})`;
                const color = pos ? "#34d399" : "#f87171";
                const sign = pos ? "+" : "";
                const tooltip = `${etf.ticker} · ${label}&#10;Monthly Return: ${sign}${val.toFixed(2)}%`;
                return `<td style="padding: 3px 2px;">
                    <div style="padding:5px 3px; border-radius:4px; text-align:center; font-size:8.5px; font-weight:700; color:${color}; background:${bg}; border:1px solid ${border}; cursor:help; transition:filter 0.12s, transform 0.12s;"
                         title="${tooltip}"
                         onmouseover="this.style.filter='brightness(1.3)'; this.style.transform='scale(1.08)'" 
                         onmouseout="this.style.filter='none'; this.style.transform='scale(1)'">
                        ${sign}${val.toFixed(1)}%
                    </div>
                </td>`;
            };

            // Streak badge
            const streakBadge = greenStreak >= 2
                ? `<span style="font-size:7.5px; font-weight:700; color:#f59e0b; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.25); border-radius:3px; padding:1px 4px; margin-left:3px; vertical-align:middle;" title="${greenStreak} consecutive green months">🔥${greenStreak}</span>`
                : "";

            rowsHtml += `<tr style="opacity: 0; animation: pulseRowFadeIn 0.4s ease forwards; animation-delay: ${animDelay}ms; border-bottom: 1px solid rgba(255,255,255,0.025); background:${rowBg}; ${rowBorder} cursor:pointer; transition: background 0.15s;" 
                             data-pulse-ticker="${etf.ticker}"
                             onclick="if(window.showEtfDetails){ window.showEtfDetails('${etf.ticker}', false); } if(window.selectAnalyticsTicker){ window.selectAnalyticsTicker('${etf.ticker}'); } const btnD = document.getElementById('btn-view-directory'); if(btnD){ btnD.click(); }"
                             title="Click to view full ${etf.ticker} tearsheet and profile"
                             onmouseover="this.style.background='rgba(0,242,254,0.06)'" onmouseout="this.style.background='${rowBg}'">
                <td style="padding: 5px 6px; white-space: nowrap;">
                    <span style="font-size: 9px; font-weight: 800; color: var(--accent); background: rgba(0,242,254,0.07); border: 1px solid rgba(0,242,254,0.15); border-radius: 4px; padding: 2px 5px; display: inline-block;">
                        ${etf.ticker}
                    </span>${streakBadge}${selectedBadge}
                </td>
                <td style="padding: 5px 6px; font-size: 9.5px; color: var(--text-secondary); max-width: 110px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${etf.name}">${etf.name}</td>
                ${fmtYCell(yRet)}
                ${monthReturns.map((v, i) => fmtCell(v, headerLabels[i])).join("")}
            </tr>`;
        });

        // Insert spotlight banner before table container if spotlight banner element exists, or at start of table wrapper
        const heatmapContainer = document.getElementById("pulse-heatmap-container");
        const existingBanner = document.getElementById("pulse-spotlight-banner");
        if (existingBanner) existingBanner.remove();
        if (spotlightBannerHtml && heatmapContainer) {
            const bDiv = document.createElement("div");
            bDiv.id = "pulse-spotlight-banner";
            bDiv.innerHTML = spotlightBannerHtml;
            heatmapContainer.parentNode.insertBefore(bDiv, heatmapContainer);
        }

        matrixTable.innerHTML = headerHtml + rowsHtml + "</tbody>";

        // Inject animation keyframe once
        if (!document.getElementById("pulse-keyframe-style")) {
            const s = document.createElement("style");
            s.id = "pulse-keyframe-style";
            s.textContent = `
                @keyframes pulseRowFadeIn {
                    from { opacity: 0; transform: translateY(4px); }
                    to   { opacity: 1; transform: translateY(0); }
                }
            `;
            document.head.appendChild(s);
        }

        if (window.lucide) lucide.createIcons();
        if (window.updateWatchlistStarButtons) window.updateWatchlistStarButtons();

        // Populate Winners / Losers / Streaks side panels
        _renderPulseSidePanels(sorted);
    }

    function _renderPulseSidePanels(sorted) {
        const winnersEl = document.getElementById("pulse-winners-list");
        const losersEl  = document.getElementById("pulse-losers-list");
        const streakEl  = document.getElementById("pulse-streaks-list");

        const withReturns = sorted.filter(d => d.yRet !== null);

        // Top 5 Winners
        if (winnersEl) {
            const top5 = [...withReturns].sort((a, b) => b.yRet - a.yRet).slice(0, 5);
            const maxRet = top5[0]?.yRet || 1;
            winnersEl.innerHTML = top5.length === 0
                ? `<span style="font-size:10px; color:var(--text-muted);">No data</span>`
                : top5.map(d => {
                    const barW = Math.max(4, (d.yRet / maxRet) * 100);
                    return `<div style="display:flex; align-items:center; gap:7px;">
                        <span style="font-size:9px; font-weight:800; color:var(--accent); min-width:46px; background:rgba(0,242,254,0.07); border:1px solid rgba(0,242,254,0.15); border-radius:3px; padding:2px 4px; text-align:center;">${d.etf.ticker}</span>
                        <div style="flex:1; background:rgba(255,255,255,0.05); border-radius:3px; height:8px; overflow:hidden;">
                            <div style="width:${barW}%; height:100%; background:linear-gradient(90deg, rgba(16,185,129,0.6), rgba(16,185,129,0.9)); border-radius:3px; transition:width 0.5s ease;"></div>
                        </div>
                        <span style="font-size:9px; font-weight:700; color:#34d399; min-width:38px; text-align:right;">+${d.yRet.toFixed(1)}%</span>
                    </div>`;
                }).join("");
        }

        // Bottom 5 Losers
        if (losersEl) {
            const bot5 = [...withReturns].sort((a, b) => a.yRet - b.yRet).slice(0, 5);
            const minRet = Math.abs(bot5[0]?.yRet || 1);
            losersEl.innerHTML = bot5.length === 0
                ? `<span style="font-size:10px; color:var(--text-muted);">No data</span>`
                : bot5.map(d => {
                    const barW = Math.max(4, (Math.abs(d.yRet) / minRet) * 100);
                    const sign = d.yRet >= 0 ? "+" : "";
                    return `<div style="display:flex; align-items:center; gap:7px;">
                        <span style="font-size:9px; font-weight:800; color:#f87171; min-width:46px; background:rgba(239,68,68,0.07); border:1px solid rgba(239,68,68,0.15); border-radius:3px; padding:2px 4px; text-align:center;">${d.etf.ticker}</span>
                        <div style="flex:1; background:rgba(255,255,255,0.05); border-radius:3px; height:8px; overflow:hidden;">
                            <div style="width:${barW}%; height:100%; background:linear-gradient(90deg, rgba(239,68,68,0.6), rgba(239,68,68,0.9)); border-radius:3px; transition:width 0.5s ease;"></div>
                        </div>
                        <span style="font-size:9px; font-weight:700; color:#f87171; min-width:38px; text-align:right;">${sign}${d.yRet.toFixed(1)}%</span>
                    </div>`;
                }).join("");
        }

        // Streak Leaders (3+ consecutive green months)
        if (streakEl) {
            const streakers = sorted.filter(d => d.greenStreak >= 2).sort((a, b) => b.greenStreak - a.greenStreak).slice(0, 5);
            streakEl.innerHTML = streakers.length === 0
                ? `<div style="font-size:10px; color:var(--text-muted); text-align:center; padding:10px 0;">No green streaks detected</div>`
                : streakers.map(d => `
                    <div style="display:flex; align-items:center; justify-content:space-between; padding: 5px 7px; background:rgba(245,158,11,0.05); border:1px solid rgba(245,158,11,0.12); border-radius:5px;">
                        <span style="font-size:9.5px; font-weight:800; color:var(--accent);">${d.etf.ticker}</span>
                        <div style="display:flex; gap:2px;">
                            ${Array.from({length: Math.min(d.greenStreak, 8)}).map(() => `<span style="width:6px; height:10px; background:#34d399; border-radius:1px; opacity:0.85; display:inline-block;"></span>`).join("")}
                        </div>
                        <span style="font-size:9px; color:#f59e0b; font-weight:700;">${d.greenStreak}M 🔥</span>
                    </div>`).join("");
        }
    }


    // --- HOLDINGS HISTORICAL SYNC AND FALLBACK HELPERS ---
    async function loadLocalHistoricalHoldings() {
        try {
            console.log("Fetching local historical holdings JSON...");
            const res = await fetch('/local_historical_holdings.json');
            if (res.ok) {
                historicalHoldings = await res.json();
                console.log(`[sync] Loaded ${historicalHoldings.length} historical holdings from local fallback JSON.`);
                
                // Merge factsheet_url and holdings into local etfs
                historicalHoldings.forEach(item => {
                    const matchedEtf = etfs.find(e => e.ticker === item.ticker);
                    if (matchedEtf) {
                        if (!matchedEtf.factsheet_url) {
                            matchedEtf.factsheet_url = item.factsheet_url;
                        }
                    }
                });
            }
        } catch (e) {
            console.warn("[warning] Failed to load local historical holdings fallback file:", e);
        }
    }

    function cleanHoldingName(name) {
        if (!name) return "";
        return name
            .replace(/\s+(?:Ltd|Plc|Group|Corp|Co|Incorporated|Inc|Holding|Holdings|Limited|Ord Shs|Ord|Shs)\b/gi, '')
            .replace(/\b(?:Class A|Class C|Ordinary Shares)\b/gi, '')
            .trim();
    }

    // Historical holdings comparison removed as per requirements

    async function getFactsheetUrlForTicker(ticker) {
        const etf = etfs.find(e => e.ticker === ticker);
        if (etf && etf.factsheet_url) return etf.factsheet_url;
        
        try {
            if (isDbAvailable()) {
                const supabaseClient = getSupabaseClient();
                const { data, error } = await supabaseClient
                    .from('etfs')
                    .select('factsheet_url')
                    .eq('ticker', ticker)
                    .single();
                if (!error && data && data.factsheet_url) {
                    if (etf) etf.factsheet_url = data.factsheet_url;
                    return data.factsheet_url;
                }
            }
        } catch (e) {
            console.debug("Failed to get factsheet_url for ticker:", ticker, e);
        }
        
        // Fallback to local historicalHoldings
        const matched = historicalHoldings.find(h => h.ticker === ticker);
        if (matched && matched.factsheet_url) {
            if (etf) etf.factsheet_url = matched.factsheet_url;
            return matched.factsheet_url;
        }
        return null;
    }

    // --- DETAILED SELECTED ETF PRICE ACTION LOG CARD ---
    async function showEtfDetails(ticker, shouldScroll = false) {
        if (!ticker) return;
        const cleanTicker = String(ticker).trim().toUpperCase();

        const etfList = (typeof etfs !== "undefined" && Array.isArray(etfs) && etfs.length > 0)
            ? etfs
            : (Array.isArray(window.etfs) && window.etfs.length > 0)
                ? window.etfs
                : (state && Array.isArray(state.etfs) && state.etfs.length > 0)
                    ? state.etfs
                    : (window.JSE_DATA?.etfs || []);

        const etf = etfList.find(e => (e.ticker || '').toUpperCase() === cleanTicker);
        if (!etf) {
            console.warn("[registry] showEtfDetails: ETF not found for ticker:", ticker);
            return;
        }

        const placeholderEl = document.getElementById("details-placeholder") || (typeof detailsPlaceholder !== "undefined" ? detailsPlaceholder : null);
        const contentEl = document.getElementById("details-content") || (typeof detailsContent !== "undefined" ? detailsContent : null);
        const skeletonEl = document.getElementById("details-skeleton") || (typeof detailsSkeleton !== "undefined" ? detailsSkeleton : null);

        if (placeholderEl) placeholderEl.classList.add("hide");
        if (skeletonEl) skeletonEl.classList.add("hide");
        if (contentEl) contentEl.classList.remove("hide");

        const detailsPlaceholder = placeholderEl;
        const detailsContent = contentEl;

        activeDetailTicker = etf.ticker;
        if (typeof state !== "undefined" && state) state.activeDetailTicker = etf.ticker;
        window.activeDetailTicker = etf.ticker;

        // If actual Yahoo Finance data is not yet loaded for this ETF, fetch live and re-render
        if (!etf.isActualYahooData && !etf._fetchingYahoo) {
            etf._fetchingYahoo = true;
            fetch(`/api/yahoo-chart?ticker=${encodeURIComponent(etf.ticker)}`)
                .then(r => r.ok ? r.json() : null)
                .then(live => {
                    if (live && live.success) {
                        etf.price = live.latestPrice;
                        etf.volume = live.latestVolume;
                        etf.dailyVolume = live.latestVolume;
                        etf.dailyVolumeZar = live.turnoverZar;
                        etf.adtvZar = live.turnoverZar;
                        etf.rYtd = live.ytdReturn;
                        etf.r30 = live.r30;
                        etf.r90 = live.r90;
                        etf.r180 = live.r180;
                        etf.r250 = live.r250;
                        if (live.history && live.history.length > 0) {
                            etf.history = live.history;
                            etf.historyDates = live.historyDates;
                            etf.historyVolumes = live.historyVolumes;
                        }
                        etf.isActualYahooData = true;
                        if (activeDetailTicker === etf.ticker) {
                            showEtfDetails(etf.ticker, false);
                        }
                    }
                })
                .catch(() => {})
                .finally(() => { etf._fetchingYahoo = false; });
        }

        // Keep URL in sync without triggering page reload or disrupting scroll
        try {
            if (typeof window !== "undefined" && window.location && window.history && typeof window.history.replaceState === "function") {
                const curUrl = new URL(window.location.href);
                if (curUrl.searchParams.get("ticker") !== etf.ticker) {
                    curUrl.searchParams.set("ticker", etf.ticker);
                    window.history.replaceState(window.history.state, "", curUrl.toString());
                }
            }
        } catch (urlSyncErr) {
            console.debug('[registry] URL sync notice:', urlSyncErr);
        }

        // Highlight matching row in the ETF table
        const tableRows = document.querySelectorAll("#etf-table-body tr");
        tableRows.forEach(row => {
            const isMatch = (row.dataset.ticker || '').toUpperCase() === etf.ticker.toUpperCase();
            row.classList.toggle("detail-active", isMatch);
            if (isMatch && shouldScroll) {
                row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        });

        // Calculate Daily price movement (Today vs Yesterday)
        const prices = etf.history || [];
        const todayPrice = prices.length > 0 ? prices[prices.length - 1] : 100.0;
        const yesterdayPrice = prices.length > 1 ? prices[prices.length - 2] : todayPrice;
        const changeZar = todayPrice - yesterdayPrice;
        const changePct = yesterdayPrice !== 0 ? (changeZar / yesterdayPrice) * 100 : 0.0;

        const isPositive = changeZar >= 0;
        const changeSign = isPositive ? "+" : "";
        const changeClass = isPositive ? "pos-change" : "neg-change";

        // Build holdings rows with visual progress bars
        let holdingsHtml = "";
        
        if (etf.holdings && etf.holdings.length > 0) {
            etf.holdings.forEach(holding => {
                holdingsHtml += `
                    <div class="holding-row" style="display:flex; flex-direction:column; gap:4px; margin-bottom: 8px;">
                        <div class="holding-meta" style="display:flex; justify-content:space-between; font-size:11px;">
                            <span class="holding-name" style="font-weight:600; color:var(--text-primary); max-width: 75%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${holding.name}</span>
                            <span class="holding-weight" style="font-weight:700; color:var(--accent);">${holding.weight.toFixed(2)}%</span>
                        </div>
                        <div class="holding-bar-track" style="height:6px; background:rgba(255,255,255,0.04); border-radius:3px; overflow:hidden; border:1px solid var(--border-color);">
                            <div class="holding-bar-fill" style="width: ${holding.weight}%; height:100%; border-radius:3px; background:linear-gradient(90deg, #00f2fe 0%, #7c3aed 100%);"></div>
                        </div>
                    </div>
                `;
            });
        } else {
            holdingsHtml = `
                <div style="padding: 16px; background: rgba(245,158,11,0.06); border: 1px dashed rgba(245,158,11,0.3); border-radius: 8px; text-align: left;">
                    <div style="display: flex; align-items: center; gap: 6px; color: #f59e0b; font-size: 11px; font-weight: 700; margin-bottom: 4px;">
                        <i data-lucide="alert-triangle" style="width: 14px; height: 14px;"></i>
                        <span>Issuer Holdings Disclosure Pending</span>
                    </div>
                    <p style="font-size: 10.5px; color: var(--text-muted); margin: 0; line-height: 1.4;">
                        Detailed look-through constituent breakdown is pending quarterly statutory publication from ${etf.issuer || "the issuer"}. Underlying exposure is never invented.
                    </p>
                </div>
            `;
        }

        const isUsd = state.currencyMode === "USD";
        const isGrossTerVal = state.terMode === "GROSS";
        const terPctVal = (etf.ter && !isNaN(etf.ter)) ? parseFloat(etf.ter) : 0;
        const fxChange1yVal = (state.fxChange1y && !isNaN(state.fxChange1y)) ? state.fxChange1y : -0.0819;
        const fxChangeYtdVal = (state.fxChangeYtd && !isNaN(state.fxChangeYtd)) ? state.fxChangeYtd : -0.0111;
        const fxChange180dVal = (state.fxChange180d && !isNaN(state.fxChange180d)) ? state.fxChange180d : -0.0350;
        const fxChange90dVal = (state.fxChange90d && !isNaN(state.fxChange90d)) ? state.fxChange90d : -0.0150;
        const fxChange30dVal = (state.fxChange30d && !isNaN(state.fxChange30d)) ? state.fxChange30d : -0.0050;
        const fxRateNowVal = (state.usdZarRate && !isNaN(state.usdZarRate)) ? state.usdZarRate : 16.6203;

        const getPeriodFxDetails = (days) => {
            if (days <= 25) return fxChange30dVal;
            if (days <= 70) return fxChange90dVal;
            if (days <= 130) return fxChange180dVal;
            if (days <= 200) return fxChangeYtdVal;
            return fxChange1yVal;
        };

        // Approximate trading days elapsed since Jan 1 for clickable YTD chart slice
        const now = new Date();
        const ytdDays = Math.round((now - new Date(now.getFullYear(), 0, 1)) / (1000 * 60 * 60 * 24) * 5 / 7);

        // Helper to calculate currency converted & TER fee adjusted return % for modal cards
        const calcReturnDetails = (zarRet, periodDays = 250) => {
            if (zarRet === undefined || zarRet === null || isNaN(zarRet)) return null;
            let baseRet = zarRet;
            if (isGrossTerVal && terPctVal > 0) {
                const proRatedFee = terPctVal * (periodDays / 250);
                baseRet = zarRet + proRatedFee;
            }
            if (!isUsd) return baseRet;
            const periodFx = getPeriodFxDetails(periodDays);
            return (((1 + (baseRet / 100)) / (1 + periodFx)) - 1) * 100;
        };

        const r30Val = calcReturnDetails(etf.r30, 21);
        const r90Val = calcReturnDetails(etf.r90, 63);
        const r180Val = calcReturnDetails(etf.r180, 126);
        let rawYtd = (etf.rYtd !== null && etf.rYtd !== undefined && !isNaN(etf.rYtd)) ? etf.rYtd : null;
        if (rawYtd === null) {
            if (typeof calculateYtdReturn === 'function') {
                rawYtd = calculateYtdReturn(etf);
            }
            if (rawYtd === null && prices && prices.length > 1) {
                const ytdLookback = Math.min(prices.length - 1, ytdDays || 170);
                const ytdBase = prices[prices.length - 1 - ytdLookback];
                if (ytdBase && ytdBase > 0) {
                    rawYtd = parseFloat(((todayPrice - ytdBase) / ytdBase * 100).toFixed(2));
                }
            }
            if (rawYtd !== null) etf.rYtd = rawYtd;
        }
        const rYtdVal = rawYtd !== null ? calcReturnDetails(rawYtd, ytdDays) : null;
        const r250Val = calcReturnDetails(etf.r250, 250);

        const returnPrefix = isUsd ? "$ " : "";

        const r30Class = r30Val !== null && r30Val >= 0 ? "pos-change" : "neg-change";
        const r30Sign = r30Val !== null && r30Val >= 0 ? "+" : "";
        const r30Display = r30Val !== null ? `${returnPrefix}${r30Sign}${r30Val.toFixed(1)}%` : "N/A";

        const r90Class = r90Val !== null && r90Val >= 0 ? "pos-change" : "neg-change";
        const r90Sign = r90Val !== null && r90Val >= 0 ? "+" : "";
        const r90Display = r90Val !== null ? `${returnPrefix}${r90Sign}${r90Val.toFixed(1)}%` : "N/A";

        const r180Class = r180Val !== null && r180Val >= 0 ? "pos-change" : "neg-change";
        const r180Sign = r180Val !== null && r180Val >= 0 ? "+" : "";
        const r180Display = r180Val !== null ? `${returnPrefix}${r180Sign}${r180Val.toFixed(1)}%` : "N/A";

        const rYtdClass = rYtdVal !== null && rYtdVal >= 0 ? "pos-change" : "neg-change";
        const rYtdSign = rYtdVal !== null && rYtdVal >= 0 ? "+" : "";
        const rYtdDisplay = rYtdVal !== null ? `${returnPrefix}${rYtdSign}${rYtdVal.toFixed(1)}%` : "N/A";

        const r250Class = r250Val !== null && r250Val >= 0 ? "pos-change" : "neg-change";
        const r250Sign = r250Val !== null && r250Val >= 0 ? "+" : "";
        const r250Display = r250Val !== null ? `${returnPrefix}${r250Sign}${r250Val.toFixed(1)}%` : "N/A";

        const terAdj1y = (isGrossTerVal && terPctVal > 0) ? terPctVal : 0;
        const zar1yRetVal = (etf.r250 ?? 0) + terAdj1y;
        const usd1yRetVal = (((1 + (zar1yRetVal / 100)) / (1 + fxChange1yVal)) - 1) * 100;
        const fxDiff1yVal = usd1yRetVal - zar1yRetVal;

        const zar1yClass = zar1yRetVal >= 0 ? "pos-change" : "neg-change";
        const zar1ySign = zar1yRetVal >= 0 ? "+" : "";

        const usd1yClass = usd1yRetVal >= 0 ? "pos-change" : "neg-change";
        const usd1ySign = usd1yRetVal >= 0 ? "+" : "";

        const fxDiffClass = fxDiff1yVal >= 0 ? "pos-change" : "neg-change";
        const fxDiffSign = fxDiff1yVal >= 0 ? "+" : "";

        const isDetailWatched = typeof window.isTickerInWatchlist === "function" && window.isTickerInWatchlist(etf.ticker);
        const starFill = isDetailWatched ? "#f59e0b" : "none";
        const starColor = isDetailWatched ? "#f59e0b" : "var(--text-muted)";
        const starTitle = isDetailWatched ? "Remove from Watchlist" : "Add to Watchlist";
        const taxonomyMeta = classifyEtf(etf);
        const scoreMeta = calculateEtfQualityScore(etf);

        // Build trailing 12-month performance pulse & monthly breakdown
        const curDate = new Date();
        const detailMonths = [];
        const L_dp = prices.length;
        const daysPerMonthDp = L_dp >= 240 ? 20.8 : Math.max(1, L_dp / 12);

        if (L_dp >= 10) {
            for (let m = 11; m >= 0; m--) {
                const endIdx = Math.min(L_dp - 1, Math.round(L_dp - 1 - m * daysPerMonthDp));
                const startIdx = Math.max(0, Math.round(L_dp - 1 - (m + 1) * daysPerMonthDp));
                if (startIdx < endIdx) {
                    const sp = prices[startIdx];
                    const ep = prices[endIdx];
                    if (sp > 0 && ep > 0) {
                        const ret = ((ep - sp) / sp) * 100;
                        const d = new Date(curDate.getFullYear(), curDate.getMonth() - 1 - m, 1);
                        const label = d.toLocaleString('en-US', { month: 'short' }) + " '" + d.getFullYear().toString().slice(-2);
                        detailMonths.push({
                            label,
                            ret: parseFloat(ret.toFixed(2)),
                            sp: sp.toFixed(2),
                            ep: ep.toFixed(2)
                        });
                    }
                }
            }
        }

        let bestMonth = null;
        let worstMonth = null;
        let posCount = 0;
        let sumRet = 0;
        let detailStreak = 0;

        detailMonths.forEach(m => {
            sumRet += m.ret;
            if (m.ret > 0) posCount++;
            if (!bestMonth || m.ret > bestMonth.ret) bestMonth = m;
            if (!worstMonth || m.ret < worstMonth.ret) worstMonth = m;
        });

        for (let i = detailMonths.length - 1; i >= 0; i--) {
            if (detailMonths[i].ret > 0) detailStreak++;
            else break;
        }

        const winRate = detailMonths.length > 0 ? Math.round((posCount / detailMonths.length) * 100) : 0;
        const avgMonthlyRet = detailMonths.length > 0 ? (sumRet / detailMonths.length) : 0;

        let monthlyGridPillsHtml = "";
        if (detailMonths.length > 0) {
            monthlyGridPillsHtml = detailMonths.map(m => {
                const pos = m.ret >= 0;
                const sign = pos ? "+" : "";
                const intensity = Math.min(1, Math.abs(m.ret) / 8);
                const bg = pos ? `rgba(16,185,129,${0.08 + intensity * 0.28})` : `rgba(239,68,68,${0.08 + intensity * 0.28})`;
                const border = pos ? `rgba(16,185,129,${0.25 + intensity * 0.3})` : `rgba(239,68,68,${0.25 + intensity * 0.3})`;
                const color = pos ? "#34d399" : "#f87171";
                const title = `${etf.ticker} · ${m.label}&#10;Return: ${sign}${m.ret.toFixed(2)}%&#10;Price: R${m.sp} → R${m.ep}`;
                return `
                    <div style="background: ${bg}; border: 1px solid ${border}; border-radius: 6px; padding: 6px 4px; text-align: center; cursor: default; transition: transform 0.15s ease, filter 0.15s ease;"
                         title="${title}"
                         onmouseover="this.style.transform='translateY(-2px)'; this.style.filter='brightness(1.2)'"
                         onmouseout="this.style.transform='none'; this.style.filter='none'">
                        <span style="font-size: 8.5px; color: var(--text-muted); display: block; text-transform: uppercase; font-weight: 600; margin-bottom: 2px;">${m.label}</span>
                        <span style="font-size: 11px; font-weight: 800; color: ${color}; line-height: 1;">${sign}${m.ret.toFixed(1)}%</span>
                    </div>
                `;
            }).join("");
        } else {
            monthlyGridPillsHtml = `<div style="grid-column: 1 / -1; text-align: center; font-size: 11px; color: var(--text-muted); padding: 8px;">Trailing monthly price series initializing...</div>`;
        }

        // Inject content
        detailsContent.innerHTML = `
            <div class="selected-etf-grid">
                <!-- LEFT SIDE: Profile details -->
                <div class="selected-etf-profile">
                    <div class="detail-head-row" style="border-bottom: 1px solid var(--border-color); padding-bottom: 8px; margin-bottom: 10px;">
                        <div class="detail-title-block">
                            <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px; flex-wrap:wrap;">
                                <span class="detail-sub-issuer">${etf.issuer} · ${etf.assetClass} · ${etf.risk} Risk</span>
                                ${taxonomyMeta ? taxonomyMeta.badgeHtml : ''}
                                ${renderQualityScoreBadge(scoreMeta)}
                                ${renderProvenanceBadgeHtml({ datasetKey: "jse_prices", customLabel: "JSE Verified" })}
                            </div>
                            <h4 style="font-size: 16px; font-weight: 800; color: var(--text-primary); display: flex; align-items: center; gap: 8px;">
                                <button type="button" class="btn-watchlist-toggle ${isDetailWatched ? 'is-watching' : ''}" data-watchlist-ticker="${etf.ticker}" title="${starTitle}" onclick="window.toggleWatchlist && window.toggleWatchlist('${etf.ticker}'); showEtfDetails('${etf.ticker}');">
                                    <i data-lucide="star" style="width: 16px; height: 16px; fill: ${starFill}; color: ${starColor};"></i>
                                </button>
                                <span>[${etf.ticker}] ${etf.name}</span>
                                ${isDetailWatched ? '<span class="watchlist-tag" style="margin-left: 6px;"><i data-lucide="star" style="width:9px;height:9px;fill:#f59e0b;color:#f59e0b;"></i> On Watchlist</span>' : ''}
                            </h4>
                        </div>
                        <div class="detail-price-change-row">
                            <span class="detail-price" style="font-size: 20px; font-weight: 800; color: var(--text-primary); line-height: 1;">R${todayPrice.toFixed(2)}</span>
                            <span class="detail-change ${changeClass}" style="font-size: 12px; font-weight: 700; margin-top: 2px;" title="1-Day (Today vs Yesterday) Price Movement">
                                <span style="font-size: 10px; color: var(--text-muted); font-weight: 600; margin-right: 2px;">1D:</span>
                                <i data-lucide="${isPositive ? 'trending-up' : 'trending-down'}" style="width:12px; height:12px; display:inline-block; vertical-align:middle; margin-right:2px;"></i>
                                ${changeSign}R${changeZar.toFixed(2)} (${changeSign}${changePct.toFixed(2)}%)
                            </span>
                        </div>
                    </div>
                    
                    <p class="detail-description" style="font-size:12px; color: var(--text-secondary); line-height:1.4; margin: 12px 0;">${etf.description}</p>
                    
                    <!-- Dividend, Volume & TER payable block -->
                    <div class="detail-dividend-schedule glass-box" style="display:grid; grid-template-columns: repeat(4, 1fr); gap: 10px; padding:10px 14px; margin-bottom:12px; border-radius:var(--radius-sm); border:1px solid rgba(0,242,254,0.15); background:rgba(0,242,254,0.02);">
                        <div>
                            <span class="e-label" style="display:block; font-size:9px; color:var(--text-muted);">DIVIDEND YIELD</span>
                            <span class="e-val" style="font-size:14px; font-weight:700; color:var(--accent);">${etf.yield.toFixed(2)}%</span>
                        </div>
                        <div style="text-align:center;">
                            <span class="e-label" style="display:block; font-size:9px; color:var(--text-muted);">DAILY VOLUME</span>
                            <span class="e-val" style="font-size:14px; font-weight:700; color:#38bdf8;">${(typeof window.formatVolume === "function" ? window.formatVolume(etf.volume || etf.dailyVolume) : (etf.volume || 0).toLocaleString())}</span>
                            <span style="font-size:9.5px; color:var(--text-muted); display:block;">Turnover: ${(typeof window.formatVolumeZar === "function" ? window.formatVolumeZar(etf.dailyVolumeZar || etf.adtvZar) : 'R' + (etf.dailyVolumeZar || etf.adtvZar || 0).toLocaleString())}</span>
                        </div>
                        <div style="text-align:center;">
                            <span class="e-label" style="display:block; font-size:9px; color:var(--text-muted);">ANNUAL TER FEE</span>
                            <span class="e-val" style="font-size:14px; font-weight:700; color:#a855f7;">${terPctVal.toFixed(2)}% ${isGrossTerVal ? '(Gross Mode)' : '(Net Mode)'}</span>
                        </div>
                        <div style="text-align:right;">
                            <span class="e-label" style="display:block; font-size:9px; color:var(--text-muted);">PAYABLE SCHEDULE</span>
                            <span class="e-val" style="font-size:11.5px; font-weight:700; color:var(--text-primary);">${etf.payoutFrequency} (${etf.payoutMonths})</span>
                        </div>
                    </div>

                    <!-- Clickable Returns Block -->
                    <div style="margin-top: 15px; margin-bottom: 10px;">
                        <span style="display:block; font-size:11px; font-weight:700; text-transform:uppercase; color:var(--text-secondary); letter-spacing:0.5px; margin-bottom:8px;">Performance Returns (Click to chart price)</span>
                        <div class="mini-returns-grid" style="display:grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 12px;">
                            <div class="mini-return-card clickable-timeframe" data-timeframe="21" style="background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 8px; text-align: center; cursor: pointer; transition: all 0.2s ease;">
                                <span class="mini-card-label" style="display:block; font-size:9px; color:var(--text-muted); text-transform:uppercase; margin-bottom:2px;">1-Month</span>
                                <span class="mini-card-val ${r30Class}" style="font-size:13px; font-weight:700;">${r30Display}</span>
                            </div>
                            <div class="mini-return-card clickable-timeframe" data-timeframe="63" style="background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 8px; text-align: center; cursor: pointer; transition: all 0.2s ease;">
                                <span class="mini-card-label" style="display:block; font-size:9px; color:var(--text-muted); text-transform:uppercase; margin-bottom:2px;">3-Month</span>
                                <span class="mini-card-val ${r90Class}" style="font-size:13px; font-weight:700;">${r90Display}</span>
                            </div>
                            <div class="mini-return-card clickable-timeframe" data-timeframe="126" style="background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 8px; text-align: center; cursor: pointer; transition: all 0.2s ease;">
                                <span class="mini-card-label" style="display:block; font-size:9px; color:var(--text-muted); text-transform:uppercase; margin-bottom:2px;">6-Month</span>
                                <span class="mini-card-val ${r180Class}" style="font-size:13px; font-weight:700;">${r180Display}</span>
                            </div>
                            <div class="mini-return-card clickable-timeframe" data-timeframe="${ytdDays}" style="background: rgba(245,158,11,0.04); border: 1px solid rgba(245,158,11,0.25); border-radius: var(--radius-sm); padding: 8px; text-align: center; cursor: pointer; transition: all 0.2s ease;" title="Year-to-Date return from 1 Jan ${new Date().getFullYear()}">
                                <span class="mini-card-label" style="display:block; font-size:9px; color:#f59e0b; text-transform:uppercase; margin-bottom:2px; font-weight:700;">YTD ${new Date().getFullYear()}</span>
                                <span class="mini-card-val ${rYtdClass}" style="font-size:13px; font-weight:700;">${rYtdDisplay}</span>
                            </div>
                            <div class="mini-return-card clickable-timeframe" data-timeframe="250" style="background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 8px; text-align: center; cursor: pointer; transition: all 0.2s ease;">
                                <span class="mini-card-label" style="display:block; font-size:9px; color:var(--text-muted); text-transform:uppercase; margin-bottom:2px;">1-Year</span>
                                <span class="mini-card-val ${r250Class}" style="font-size:13px; font-weight:700;">${r250Display}</span>
                            </div>
                        </div>
                    </div>

                    <!-- Dedicated 12-Month Performance Heatmap Grid -->
                    <div class="glass-box etf-detail-perf-grid-card" style="padding: 12px 14px; border-radius: var(--radius-sm); border: 1px solid rgba(0, 242, 254, 0.2); background: rgba(0, 242, 254, 0.02); margin-bottom: 12px;">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 8px; flex-wrap:wrap; gap:6px;">
                            <span style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--accent); letter-spacing: 0.5px; display: flex; align-items: center; gap: 5px;">
                                <i data-lucide="calendar" style="width:13px; height:13px;"></i> Trailing 12-Month Performance Heatmap
                            </span>
                            <div style="display:flex; align-items:center; gap:8px;">
                                <span style="font-size: 10px; color: var(--text-muted);">
                                    Win Rate: <strong style="color: ${winRate >= 50 ? '#10b981' : '#ef4444'}">${posCount}/${detailMonths.length} (${winRate}%)</strong>
                                </span>
                                ${detailStreak >= 2 ? `<span style="font-size: 9.5px; font-weight: 700; color: #f59e0b; background: rgba(245,158,11,0.12); padding: 2px 6px; border-radius: 4px; border: 1px solid rgba(245,158,11,0.25);">🔥 ${detailStreak}M Streak</span>` : ''}
                                <button type="button" onclick="const btnP = document.getElementById('btn-view-pulse'); if(btnP) btnP.click();" style="font-size: 9.5px; font-weight: 700; padding: 2px 7px; border-radius: 4px; background: rgba(0, 242, 254, 0.1); border: 1px solid rgba(0, 242, 254, 0.25); color: var(--accent); cursor: pointer;" title="Open cross-market Visual Pulse Grid">
                                    Compare vs JSE <i data-lucide="external-link" style="width: 10px; height: 10px; display: inline-block; vertical-align: middle;"></i>
                                </button>
                            </div>
                        </div>

                        <!-- 12-month tiles -->
                        <div style="display: grid; grid-template-columns: repeat(6, 1fr); gap: 6px; margin-bottom: 10px;">
                            ${monthlyGridPillsHtml}
                        </div>

                        <!-- Heatmap summary stats -->
                        ${detailMonths.length > 0 ? `
                        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; text-align: center; background: rgba(0,0,0,0.25); padding: 6px; border-radius: 4px; font-size: 9.5px; border: 1px solid var(--border-color);">
                            <div>
                                <span style="color:var(--text-muted); display:block; font-size:8.5px; text-transform:uppercase;">1Y Cumulative</span>
                                <strong class="${r250Class}" style="font-size:11px;">${r250Display}</strong>
                            </div>
                            <div>
                                <span style="color:var(--text-muted); display:block; font-size:8.5px; text-transform:uppercase;">Best Month</span>
                                <strong style="color:#34d399; font-size:11px;">+${bestMonth ? bestMonth.ret.toFixed(1) : 0}% <span style="font-size:8px; opacity:0.8;">(${bestMonth ? bestMonth.label : ''})</span></strong>
                            </div>
                            <div>
                                <span style="color:var(--text-muted); display:block; font-size:8.5px; text-transform:uppercase;">Worst Month</span>
                                <strong style="color:#f87171; font-size:11px;">${worstMonth ? (worstMonth.ret >= 0 ? '+' : '') + worstMonth.ret.toFixed(1) : 0}% <span style="font-size:8px; opacity:0.8;">(${worstMonth ? worstMonth.label : ''})</span></strong>
                            </div>
                            <div>
                                <span style="color:var(--text-muted); display:block; font-size:8.5px; text-transform:uppercase;">Avg Monthly</span>
                                <strong style="color:${avgMonthlyRet >= 0 ? '#34d399' : '#f87171'}; font-size:11px;">${avgMonthlyRet >= 0 ? '+' : ''}${avgMonthlyRet.toFixed(1)}%</strong>
                            </div>
                        </div>` : ''}
                    </div>

                    <!-- USD / ZAR Currency Impact Breakdown Block -->
                    <div class="glass-box" style="padding: 10px 14px; border-radius: var(--radius-sm); border: 1px solid rgba(0, 242, 254, 0.2); background: rgba(0, 242, 254, 0.02); margin-bottom: 12px;">
                        <div style="font-size: 10px; font-weight: 700; color: var(--accent); text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center;">
                            <span><i data-lucide="repeat" style="width:11px; height:11px; display:inline-block; vertical-align:middle; margin-right:3px;"></i> USD / ZAR Currency Performance Impact</span>
                            <span style="font-size: 9.5px; color: var(--text-muted); text-transform: none;">FX Spot: R${fxRateNowVal.toFixed(2)} / USD</span>
                        </div>
                        <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; text-align: center;">
                            <div style="background: rgba(0,0,0,0.25); padding: 6px; border-radius: 4px; border: 1px solid var(--border-color);">
                                <span style="font-size: 8.5px; color: var(--text-muted); display: block; text-transform: uppercase;">1Y ZAR Return</span>
                                <span style="font-size: 12px; font-weight: 800;" class="${zar1yClass}">${zar1ySign}${zar1yRetVal.toFixed(1)}%</span>
                            </div>
                            <div style="background: rgba(0,0,0,0.25); padding: 6px; border-radius: 4px; border: 1px solid var(--border-color);">
                                <span style="font-size: 8.5px; color: var(--text-muted); display: block; text-transform: uppercase;">1Y USD Return</span>
                                <span style="font-size: 12px; font-weight: 800;" class="${usd1yClass}">$ ${usd1ySign}${usd1yRetVal.toFixed(1)}%</span>
                            </div>
                            <div style="background: rgba(0,0,0,0.25); padding: 6px; border-radius: 4px; border: 1px solid var(--border-color);">
                                <span style="font-size: 8.5px; color: var(--text-muted); display: block; text-transform: uppercase;">FX Impact / Difference</span>
                                <span style="font-size: 12px; font-weight: 800;" class="${fxDiffClass}">${fxDiffSign}${fxDiff1yVal.toFixed(1)}%</span>
                            </div>
                        </div>
                        <p style="font-size: 8.5px; color: var(--text-muted); margin: 6px 0 0 0; line-height: 1.3; text-align: left;">
                            <i data-lucide="info" style="width: 9px; height: 9px; display: inline-block; vertical-align: middle; margin-right: 2px; color: var(--accent);"></i> 
                            <strong>Currency Math:</strong> When the Rand strengthens against the USD (USD/ZAR rate falls), each ZAR earned buys <em>more</em> Dollars upon conversion, boosting USD-equivalent returns above ZAR returns.
                        </p>
                    </div>

                    <!-- Mini Chart Container -->
                    <div class="mini-chart-panel glass-box" style="height: 185px; padding: 10px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); background: rgba(0,0,0,0.15); display: flex; flex-direction: column; position: relative; margin-bottom: 12px;">
                        <canvas id="miniPerformanceChart" style="max-height: 100%; max-width: 100%;"></canvas>
                    </div>
                </div>
                
                <!-- RIGHT SIDE: Top 10 Underlying Holdings -->
                <div class="selected-etf-holdings">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 12px; flex-wrap: wrap; gap: 8px;">
                        <h4 style="font-size: 13px; font-weight: 700; text-transform: uppercase; color: var(--text-secondary); letter-spacing: 0.5px; border-left: 2px solid var(--accent); padding-left: 8px; margin: 0;">Top Underlying Holdings</h4>
                        ${renderProvenanceBadgeHtml({ datasetKey: "etf_holdings", customLabel: "Factsheet Disclosures" })}
                    </div>
                    <div class="holdings-list-wrapper" style="border: 1px solid var(--border-color); border-radius: var(--radius-sm); background: rgba(0, 0, 0, 0.15); padding: 14px; display:flex; flex-direction:column; gap:10px;">
                        ${holdingsHtml}
                    </div>
                </div>
            </div>

            <!-- Contextual Next Actions (Navigation Intelligence) -->
            <div class="detail-next-actions-bar" style="display:flex; gap:8px; flex-wrap:wrap; margin-top:16px; padding:12px; background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.06); border-radius:10px;">
                <span style="font-size:11px; font-weight:700; color:var(--text-muted); display:flex; align-items:center; margin-right:4px;">WORKFLOW ACTIONS:</span>
                <button type="button" onclick="if(window.addTickerToCompareAndOpen) { window.addTickerToCompareAndOpen('${etf.ticker}'); } else if(window.switchTabTo){ window.switchTabTo('compare'); }" class="action-btn" style="padding:5px 12px; font-size:11px; font-weight:700; border-radius:6px; background:rgba(0,242,254,0.1); color:var(--accent); border:1px solid rgba(0,242,254,0.3); cursor:pointer;">
                    <i data-lucide="arrow-left-right" style="width:12px; height:12px; display:inline-block; vertical-align:middle; margin-right:3px;"></i> Compare Fund
                </button>
                <button type="button" onclick="if(window.addTickerToBuilderAndOpen) { window.addTickerToBuilderAndOpen('${etf.ticker}'); } else if(window.switchTabTo){ window.switchTabTo('portfolios'); }" class="action-btn" style="padding:5px 12px; font-size:11px; font-weight:700; border-radius:6px; background:rgba(16,185,129,0.1); color:#10b981; border:1px solid rgba(16,185,129,0.3); cursor:pointer;">
                    <i data-lucide="plus-circle" style="width:12px; height:12px; display:inline-block; vertical-align:middle; margin-right:3px;"></i> Add to Portfolio
                </button>
                <button type="button" onclick="if(window.selectAnalyticsTicker) { window.selectAnalyticsTicker('${etf.ticker}'); } if(window.switchTabTo){ window.switchTabTo('analytics'); } else if(window.activateTabAndPanel){ window.activateTabAndPanel('analytics'); } else { window.location.href='analytics.html'; }" class="action-btn" style="padding:5px 12px; font-size:11px; font-weight:700; border-radius:6px; background:rgba(56,189,248,0.1); color:#38bdf8; border:1px solid rgba(56,189,248,0.3); cursor:pointer;">
                    <i data-lucide="bar-chart-2" style="width:12px; height:12px; display:inline-block; vertical-align:middle; margin-right:3px;"></i> Deep Analytics
                </button>
                <button type="button" onclick="if(window.switchTabTo){ window.switchTabTo('backtester'); } else if(window.activateTabAndPanel){ window.activateTabAndPanel('backtester'); } else { window.location.href='backtester.html'; }" class="action-btn" style="padding:5px 12px; font-size:11px; font-weight:700; border-radius:6px; background:rgba(245,158,11,0.1); color:#f59e0b; border:1px solid rgba(245,158,11,0.3); cursor:pointer;">
                    <i data-lucide="history" style="width:12px; height:12px; display:inline-block; vertical-align:middle; margin-right:3px;"></i> Backtest Strategy
                </button>
                <button type="button" onclick="if(window.setOverlapTickers) { window.setOverlapTickers(['${etf.ticker}', 'STX40']); } if(window.switchTabTo){ window.switchTabTo('overlap'); } else if(window.activateTabAndPanel){ window.activateTabAndPanel('overlap'); } else { window.location.href='overlap.html'; }" class="action-btn" style="padding:5px 12px; font-size:11px; font-weight:700; border-radius:6px; background:rgba(168,85,247,0.1); color:#c084fc; border:1px solid rgba(168,85,247,0.3); cursor:pointer;">
                    <i data-lucide="layers" style="width:12px; height:12px; display:inline-block; vertical-align:middle; margin-right:3px;"></i> Overlap Look-Through
                </button>
            </div>

            <!-- ETF DNA Profile Component -->
            ${renderEtfDnaComponentHtml(etf)}

            <!-- Auto-Generated Investment Thesis -->
            ${renderEtfInvestmentThesisHtml(etf)}

            <!-- Replacement & Alternative Finder Widget -->
            ${renderAlternativeFinderWidget(etf.ticker)}
        `;

        lucide.createIcons();

        // Mini Chart Implementation

        const renderLineChartForTimeframe = (days) => {
            if (miniChartInstance) {
                miniChartInstance.destroy();
            }

            const miniCtx = document.getElementById("miniPerformanceChart").getContext("2d");
            const subset = (etf.history || []).slice(-days);
            
            if (subset.length === 0) {
                return;
            }

            const labels = generateTradingDates(subset.length);
            const startVal = subset[0];
            const endVal = subset[subset.length - 1];
            const isPos = endVal >= startVal;
            const lineColor = isPos ? '#10b981' : '#ef4444';
            
            const gradient = miniCtx.createLinearGradient(0, 0, 0, 140);
            gradient.addColorStop(0, isPos ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)');
            gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');

            const isUsdMode = state.currencyMode === "USD";
            const fxRateNowVal = (state.usdZarRate && !isNaN(state.usdZarRate)) ? state.usdZarRate : 16.6203;

            miniChartInstance = new Chart(miniCtx, {
                type: 'line',
                data: {
                    labels: labels,
                    datasets: [{
                        label: isUsdMode ? 'Price (USD)' : 'Price (ZAR)',
                        data: subset,
                        borderColor: lineColor,
                        borderWidth: 1.5,
                        fill: true,
                        backgroundColor: gradient,
                        pointRadius: 0,
                        pointHoverRadius: 4,
                        tension: 0.2
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    layout: {
                        padding: {
                            left: 10,
                            right: 10,
                            bottom: 5,
                            top: 5
                        }
                    },
                    plugins: {
                        legend: { 
                            display: true,
                            labels: {
                                color: '#cbd5e1',
                                font: { family: 'Outfit', size: 9, weight: 600 }
                            }
                        },
                        tooltip: {
                            mode: 'index',
                            intersect: false,
                            callbacks: {
                                label: function(context) {
                                    if (isUsdMode) {
                                        const usdP = context.raw / fxRateNowVal;
                                        return `Price: $${usdP.toFixed(2)} USD (R${context.raw.toFixed(2)} ZAR)`;
                                    }
                                    return "Price: R" + context.raw.toFixed(2);
                                }
                            }
                        }
                    },
                    scales: {
                        x: { 
                            display: true,
                            grid: { display: false },
                            ticks: {
                                color: '#cbd5e1',
                                font: { size: 8 },
                                maxRotation: 0,
                                autoSkip: true,
                                maxTicksLimit: 4
                            },
                            title: {
                                display: true,
                                text: 'Date',
                                color: '#8492a6',
                                font: { family: 'Outfit', size: 8, weight: 600 }
                            }
                        },
                        y: {
                            grid: { color: 'rgba(255,255,255,0.03)' },
                            ticks: { 
                                color: '#cbd5e1', 
                                font: { size: 9 },
                                callback: function(value) {
                                    if (isUsdMode) return "$" + (value / fxRateNowVal).toFixed(2);
                                    return "R" + value.toFixed(1);
                                }
                            },
                            title: {
                                display: true,
                                text: isUsdMode ? 'Price (USD)' : 'Price (ZAR)',
                                color: '#8492a6',
                                font: { family: 'Outfit', size: 8, weight: 600 }
                            }
                        }
                    }
                }
            });
        };

        // Auto-render 1-Month chart by default and highlight 1-Month card
        const cards = detailsContent.querySelectorAll(".mini-return-card");
        const oneMonthCard = detailsContent.querySelector(".mini-return-card[data-timeframe='21']");
        if (oneMonthCard) {
            oneMonthCard.style.borderColor = "var(--accent)";
            oneMonthCard.style.background = "rgba(0, 242, 254, 0.05)";
        }
        renderLineChartForTimeframe(21);

        cards.forEach(card => {
            card.addEventListener("click", () => {
                cards.forEach(c => {
                    c.style.borderColor = "var(--border-color)";
                    c.style.background = "rgba(255,255,255,0.02)";
                });
                card.style.borderColor = "var(--accent)";
                card.style.background = "rgba(0, 242, 254, 0.05)";

                const tf = parseInt(card.dataset.timeframe);
                renderLineChartForTimeframe(tf);
            });
        });

        setupRegistryAiAnalyst(etf);
        setupRegistryCrewAiAnalyst(etf);
        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

        // Smooth scroll to the ETF details panel and trigger highlight pulse
        if (shouldScroll) {
            const detailsPanel = document.getElementById("selected-etf-details-panel");
            if (detailsPanel) {
                setTimeout(() => {
                    detailsPanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    detailsPanel.classList.remove("panel-highlight-pulse");
                    void detailsPanel.offsetWidth; // trigger reflow to replay CSS pulse
                    detailsPanel.classList.add("panel-highlight-pulse");
                }, 80);
            }
        }

        // Background price history fetch from DB if needed
        if (etf.needsDbHistoryFetch) {
            ensureEtfHistoryLoaded(etf.ticker).then(() => {
                // Re-render chart and returns once real DB history lands without jumping viewport or overwriting newer selection
                if (activeDetailTicker === etf.ticker) {
                    showEtfDetails(etf.ticker, false);
                }
            }).catch(err => console.debug('[registry] Background history fetch note:', err));
        }
    }

    // --- ETF HOLDINGS ANALYSIS ENGINE ---
    function generateLocalHeuristicEtfReport(etf) {
        const assetClass = etf.assetClass || "Equity";
        const risk = etf.risk || "Medium";
        const name = etf.name || "";
        const ticker = etf.ticker || "";
        const yieldVal = etf.yield || 0.0;
        const ter = etf.ter || 0.2;

        let positives = [];
        let negatives = [];

        if (assetClass === "SA Equity") {
            positives.push(`<strong>JSE Corporate Leaders:</strong> Backed by blue-chip JSE heavyweights (like ${etf.holdings && etf.holdings[0] ? etf.holdings[0].name : "Naspers"}) providing high operational cash flows.`);
            positives.push(`<strong>Healthy Distribution:</strong> Dividend yield of ${yieldVal.toFixed(1)}% offers stable recurring payout flows.`);
            if (ter < 0.2) {
                positives.push(`<strong>Low Fees:</strong> The TER of ${ter.toFixed(2)}% represents a highly competitive cost-efficient local tracker.`);
            } else {
                positives.push(`<strong>Liquid Exposure:</strong> High market capitalisation and low bid-ask spreads allow friction-free adjustments.`);
            }

            negatives.push(`<strong>Concentration Exposure:</strong> The portfolio is heavily dependent on a few JSE titans, exposing capital to company-specific risks.`);
            negatives.push(`<strong>ZAR Denomination:</strong> Subject to South African economic structural hurdles, infrastructure bottlenecks, and currency volatility.`);
            negatives.push(`<strong>Low Growth Volatility:</strong> Limited exposure to global technology or high-growth disruptive sectors.`);
        } else if (assetClass === "Global Equity") {
            positives.push(`<strong>Disruptive Tech & Growth:</strong> Exposes South African capital to massive global themes, innovation, and technological secular trends.`);
            positives.push(`<strong>ZAR Currency Hedge:</strong> Rands are hedged against USD/EUR depreciation; currency weakness acts as a tailwind.`);
            positives.push(`<strong>True Diversification:</strong> Spreads capital across thousands of global jurisdictions, insulating from SA country-specific risks.`);

            negatives.push(`<strong>Low Cash Yields:</strong> An annual dividend yield of ${yieldVal.toFixed(1)}% provides minimal quarterly cash distribution flows.`);
            negatives.push(`<strong>Foreign Currency Drag:</strong> Hard currency appreciation (e.g. Rand strength cycles) creates a headwind for returns.`);
            if (ter > 0.4) {
                negatives.push(`<strong>High Feeder Fees:</strong> The feeder fund structure raises the total TER to ${ter.toFixed(2)}%, higher than direct international ETFs.`);
            } else {
                negatives.push(`<strong>Timezone / Tracking Error:</strong> Minor mismatch with underlying asset tracking index due to market close synchronization.`);
            }
        } else if (assetClass === "Fixed Income") {
            positives.push(`<strong>High Sovereign Yields:</strong> Earns high nominal yields of ${yieldVal.toFixed(1)}% supported by South African national treasury bonds.`);
            positives.push(`<strong>Volatility Anchor:</strong> Extremely low beta and high price stability protect capital during general equity drawdowns.`);
            positives.push(`<strong>Defensive Predictability:</strong> Fixed regular payment schedules provide predictable monthly/quarterly income streams.`);

            negatives.push(`<strong>Inflation Mismatch:</strong> Real yields can be eroded if inflation rises past the nominal coupons (unless inflation-linked).`);
            negatives.push(`<strong>Fiscal Concerns:</strong> SA sovereign credit rating downgrades or fiscal deficits could trigger bond price sell-offs.`);
            negatives.push(`<strong>Zero Capital Growth:</strong> Minimal capital compounding potential over the long term; strictly an income play.`);
        } else if (assetClass === "Commodities") {
            positives.push(`<strong>Ultimate Safe Haven:</strong> Physical backed storage (e.g. gold, platinum vaults) acts as a hedge against inflation and systemic financial crashes.`);
            positives.push(`<strong>Negative Equity Correlation:</strong> Rises when global equity and debt markets drop, stabilizing portfolio drawdowns.`);
            positives.push(`<strong>Global Hard Asset:</strong> Directly priced in USD, providing a robust hedge against Rand depreciation.`);

            negatives.push(`<strong>Zero Yield Income:</strong> Commodities do not generate cash flows, interest, or dividends (distribution is 0.0%).`);
            negatives.push(`<strong>Storage & Insurance Fees:</strong> Vault custody operations lead to a TER of ${ter.toFixed(2)}% without active management returns.`);
            negatives.push(`<strong>Cyclical Price Volatility:</strong> Driven purely by global supply/demand imbalances, leading to sharp price reversals.`);
        } else if (assetClass === "Real Estate") {
            positives.push(`<strong>High Contractual Yields:</strong> Property REITs deliver high dividend yields of ${yieldVal.toFixed(1)}% backed by physical lease contracts.`);
            positives.push(`<strong>Hard Asset Inflation Hedge:</strong> Commercial rent agreements typically escalate with CPI, acting as an inflation shield.`);
            positives.push(`<strong>Liquid Property Access:</strong> Instantly trade commercial real estate without dealing with physical property transfer delays.`);

            negatives.push(`<strong>Interest Rate Sensitivity:</strong> Highly sensitive to central bank monetary policy; rising interest rates increase financing costs and depress values.`);
            negatives.push(`<strong>Office/Retail Vacancy Risk:</strong> Structural work-from-home shifts or economic downturns raise vacancy rates.`);
            negatives.push(`<strong>Sector Concentration:</strong> High concentration in real estate exposes capital to structural sector headwinds.`);
        } else {
            positives.push(`<strong>Asset Class Exposure:</strong> Simple, liquid path to capture ${assetClass} index returns.`);
            positives.push(`<strong>Regular Payouts:</strong> Yields ${yieldVal.toFixed(1)}% paid out on a regular ${etf.payoutFrequency} schedule.`);
            negatives.push(`<strong>Index Tracking Error:</strong> Minor tracking deviations from the benchmark index under volatile markets.`);
            negatives.push(`<strong>Passive Limit:</strong> Cannot outperform the underlying index; zero ability for active tactical alpha.`);
        }

        return `
            <div class="analysis-grid">
                <div class="analysis-column">
                    <span class="analysis-column-title positive">
                        <i data-lucide="plus-circle" style="width:12px; height:12px;"></i> Holdings Positives
                    </span>
                    <ul class="analysis-list">
                        ${positives.map(p => `<li>${p}</li>`).join("")}
                    </ul>
                </div>
                <div class="analysis-column">
                    <span class="analysis-column-title negative">
                        <i data-lucide="minus-circle" style="width:12px; height:12px;"></i> Holdings Negatives
                    </span>
                    <ul class="analysis-list">
                        ${negatives.map(n => `<li>${n}</li>`).join("")}
                    </ul>
                </div>
            </div>
        `;
    }

    async function generateGeminiEtfHoldingsReport(etf, apiKey) {
        const holdingsStr = (etf.holdings || []).map(h => `${h.name} (${h.weight.toFixed(2)}%)`).join(", ");
        const prompt = `You are a highly experienced quantitative portfolio analyst.
Analyze the holdings of the following JSE ETF:
Ticker: ${etf.ticker}
Name: ${etf.name}
Asset Class: ${etf.assetClass}
Risk Level: ${etf.risk}
TER (Fees): ${etf.ter}%
Dividend Yield: ${etf.yield}%
Top Holdings: [${holdingsStr}]

Provide a concise, professional assessment of the current holdings split into positive attributes and negative/risky attributes:
1. **Positives (Pros)**: List 2-3 specific bullet points highlighting positive aspects of its current holdings (e.g. strong cash flows, diversification, defensive stability, high-growth tailwinds, low fee structure, currency hedge benefits).
2. **Negatives (Cons)**: List 2-3 specific bullet points highlighting potential risks or negative aspects (e.g. concentration risk, exposure to volatile commodity prices, local political/infrastructure hurdles, high management fees, lack of dividend growth, currency drag).

FORMATTING RULES:
- Use clean, professional HTML.
- Format the output EXACTLY inside a two-column grid. Do NOT include heading tags like <h4> or <h3>. Just write a container div with class "analysis-grid", containing two divs with class "analysis-column".
- The first "analysis-column" must start with:
  <span class="analysis-column-title positive"><i data-lucide="plus-circle" style="width:12px; height:12px;"></i> Holdings Positives</span>
  followed by an HTML list <ul class="analysis-list"> containing <li> tags with brief, bold-prefixed explanations.
- The second "analysis-column" must start with:
  <span class="analysis-column-title negative"><i data-lucide="minus-circle" style="width:12px; height:12px;"></i> Holdings Negatives</span>
  followed by an HTML list <ul class="analysis-list"> containing <li> tags with brief, bold-prefixed explanations.
- Keep each bullet point short, punchy, and highly relevant.
- Do NOT wrap the output in markdown block ticks like \`\`\`html or \`\`\$. Write raw HTML text only.
- Write with professional, objective, and executive tone.`;

        try {
            const response = await fetch(`https://generativelanguage.googleapis.com/v1/models/gemini-3.6-flash:generateContent?key=${apiKey}`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    contents: [{
                        parts: [{ text: prompt }]
                    }]
                })
            });

            if (!response.ok) {
                const errData = await response.json();
                throw new Error(errData.error?.message || `HTTP error ${response.status}`);
            }

            const data = await response.json();
            let resultText = data.candidates?.[0]?.content?.parts?.[0]?.text;
            if (!resultText) {
                throw new Error("Empty response received from Gemini LLM API.");
            }

            resultText = resultText.replace(/^\s*```html/i, "").replace(/^\s*```/i, "").replace(/```\s*$/i, "").trim();
            return resultText;
        } catch (err) {
            console.error("Gemini API call failed for ETF holdings analysis:", err);
            throw err;
        }
    }

    function setupRegistryAiAnalyst(etf) {
        const container = document.getElementById("etf-holdings-analysis-section");
        if (!container) return;

        container.innerHTML = `
            <div class="sankey-ai-analyst-wrapper glass-box" id="registry-ai-analyst-wrapper" style="margin-top: 16px; padding: 24px; display:flex; flex-direction:column; gap:12px; width: 100%;">
                <div class="ai-analyst-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                    <div class="ai-analyst-title-group" style="display:flex; align-items:center; gap:8px;">
                        <i data-lucide="sparkles" class="ai-sparkles-icon"></i>
                        <h6 style="font-size:11px; font-weight:700; text-transform:uppercase; color:var(--text-primary); letter-spacing:0.5px; margin:0;">AI Holdings Analyst</h6>
                    </div>
                    <div class="ai-analyst-actions" style="display:flex; align-items:center; gap:8px;">
                        <input type="password" class="gemini-key-input" id="registry-gemini-key" placeholder="Enter Gemini Key..." title="Your API key is saved locally in your browser's localStorage">
                        <button type="button" class="ai-analyze-btn" id="registry-ai-btn">
                            <i data-lucide="cpu" style="width: 12px; height: 12px;"></i> Analyze Holdings
                        </button>
                    </div>
                </div>
                <div class="ai-analyst-result-box" style="margin-top: 10px;">
                    <div class="ai-result-placeholder">
                        <i data-lucide="info" style="width: 13px; height: 13px;"></i>
                        <span>Click 'Analyze Holdings' to generate an AI study of <strong>${etf.ticker}</strong> holdings, risk profile, and strategic outlook.</span>
                    </div>
                    <div class="ai-result-content hide"></div>
                    <div class="ai-result-loading hide">
                        <div class="sankey-spinner"></div>
                        <span>AI Analyst is studying ${etf.ticker} holdings, expense ratios, and asset-class specific risks...</span>
                    </div>
                </div>
            </div>
        `;
        
        lucide.createIcons();

        const keyInput = document.getElementById("registry-gemini-key");
        const analyzeBtn = document.getElementById("registry-ai-btn");
        const placeholder = container.querySelector(".ai-result-placeholder");
        const content = container.querySelector(".ai-result-content");
        const loading = container.querySelector(".ai-result-loading");

        // Prepopulate key
        const storedKey = localStorage.getItem("gemini_api_key");
        if (storedKey && keyInput) {
            keyInput.value = storedKey;
        }

        if (keyInput) {
            keyInput.addEventListener("input", (e) => {
                const value = e.target.value.trim();
                if (typeof window.handleGeminiKeyChange === "function") {
                    window.handleGeminiKeyChange(value);
                } else {
                    localStorage.setItem("gemini_api_key", value);
                    const portInput = document.getElementById("portfolio-gemini-key");
                    if (portInput) portInput.value = value;
                    const buildInput = document.getElementById("builder-gemini-key");
                    if (buildInput) buildInput.value = value;
                }
            });
        }

        if (analyzeBtn) {
            analyzeBtn.addEventListener("click", async () => {
                const apiKey = keyInput.value.trim();
                if (apiKey) {
                    localStorage.setItem("gemini_api_key", apiKey);
                    // Sync other key inputs
                    const portInput = document.getElementById("portfolio-gemini-key");
                    if (portInput) portInput.value = apiKey;
                    const buildInput = document.getElementById("builder-gemini-key");
                    if (buildInput) buildInput.value = apiKey;
                } else {
                    localStorage.removeItem("gemini_api_key");
                    // Clear other inputs
                    const portInput = document.getElementById("portfolio-gemini-key");
                    if (portInput) portInput.value = "";
                    const buildInput = document.getElementById("builder-gemini-key");
                    if (buildInput) buildInput.value = "";
                }

                analyzeBtn.disabled = true;
                placeholder.classList.add("hide");
                content.classList.add("hide");
                loading.classList.remove("hide");

                try {
                    let reportHtml = "";
                    if (apiKey) {
                        reportHtml = await generateGeminiEtfHoldingsReport(etf, apiKey);
                        reportHtml = `
                            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px dashed rgba(255,255,255,0.08); padding-bottom:8px; margin-bottom:10px;">
                                <span style="font-size:10px; font-weight:700; color:var(--text-secondary); text-transform:uppercase; letter-spacing:0.5px;">AI Holdings Analyst Report</span>
                                <span class="analysis-badge ai">Gemini AI</span>
                            </div>
                            ${reportHtml}
                        `;
                    } else {
                        reportHtml = generateLocalHeuristicEtfReport(etf);
                        reportHtml = `
                            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px dashed rgba(255,255,255,0.08); padding-bottom:8px; margin-bottom:10px;">
                                <span style="font-size:10px; font-weight:700; color:var(--text-secondary); text-transform:uppercase; letter-spacing:0.5px;">AI Holdings Analyst Report</span>
                                <span class="analysis-badge heuristic">Local Analysis</span>
                            </div>
                            ${reportHtml}
                        `;
                    }

                    content.innerHTML = reportHtml;
                    loading.classList.add("hide");
                    content.classList.remove("hide");
                    lucide.createIcons();
                } catch (err) {
                    console.error("AI Holdings Analysis failed:", err);
                    content.innerHTML = `
                        <div style="color: var(--danger); font-size: 11px; display: flex; align-items: center; gap: 8px; padding: 10px 0;">
                            <i data-lucide="alert-octagon" style="width: 16px; height: 16px;"></i>
                            <span>AI Analysis Failed: ${err.message}. Please check your Gemini API key and connection, or clear the key to run the local analysis.</span>
                        </div>
                    `;
                    loading.classList.add("hide");
                    content.classList.remove("hide");
                    lucide.createIcons();
                } finally {
                    analyzeBtn.disabled = false;
                }
            });
        }
    }

    function setupRegistryCrewAiAnalyst(etf) {
        const container = document.getElementById("etf-crewai-research-section");
        if (!container) return;

        if (!document.getElementById("crewai-styles")) {
            const style = document.createElement("style");
            style.id = "crewai-styles";
            style.innerHTML = `
                .crewai-panel { margin-top: 16px; padding: 18px 20px; display: flex; flex-direction: column; gap: 14px; width: 100%; max-width: 100%; box-sizing: border-box; overflow-x: hidden; }
                .crewai-header { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; border-bottom: 1px dashed rgba(255,255,255,0.08); padding-bottom: 12px; width: 100%; box-sizing: border-box; }
                .crewai-title-group { display: flex; align-items: center; gap: 8px; }
                .crewai-keys-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
                .crewai-key-input { background: rgba(0, 0, 0, 0.25); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 6px 10px; color: var(--text-primary); font-size: 11px; outline: none; width: 180px; transition: var(--transition); box-sizing: border-box; }
                .crewai-key-input:focus { border-color: var(--accent); background: rgba(0, 0, 0, 0.4); }
                .crewai-run-btn { background: rgba(0, 242, 254, 0.1); border: 1px solid rgba(0, 242, 254, 0.2); color: var(--accent); font-weight: 600; font-size: 11px; padding: 6px 14px; border-radius: var(--radius-sm); cursor: pointer; display: flex; align-items: center; gap: 6px; transition: var(--transition); white-space: nowrap; }
                .crewai-run-btn:hover:not(:disabled) { background: rgba(0, 242, 254, 0.2); border-color: rgba(0, 242, 254, 0.4); box-shadow: 0 0 10px rgba(0, 242, 254, 0.2); }
                .crewai-run-btn:disabled { opacity: 0.5; cursor: not-allowed; }
                
                .crewai-terminal { background: rgba(10, 10, 15, 0.95); border: 1px solid #1e293b; border-radius: var(--radius-sm); padding: 12px; font-family: 'Courier New', Courier, monospace; font-size: 11px; line-height: 1.4; color: #38bdf8; max-height: 160px; overflow-y: auto; overflow-x: hidden; margin-top: 4px; box-shadow: inset 0 0 10px rgba(0,0,0,0.8); width: 100%; max-width: 100%; box-sizing: border-box; word-break: break-word; }
                .terminal-line { margin: 3px 0; word-break: break-word; overflow-wrap: break-word; }
                .terminal-line.system { color: #f43f5e; }
                .terminal-line.agent { color: #a855f7; }
                .terminal-line.success { color: #10b981; }
                
                .crewai-results-box { margin-top: 8px; display: flex; flex-direction: column; gap: 10px; width: 100%; max-width: 100%; box-sizing: border-box; overflow-x: hidden; }
                .crewai-tabs { display: flex; gap: 4px; overflow-x: auto; border-bottom: 1px solid var(--border-color); padding-bottom: 6px; width: 100%; max-width: 100%; box-sizing: border-box; }
                .crewai-tab-btn { background: none; border: 1px solid transparent; color: var(--text-muted); font-size: 11px; padding: 6px 12px; border-radius: var(--radius-sm); cursor: pointer; transition: var(--transition); white-space: nowrap; }
                .crewai-tab-btn:hover { color: var(--text-primary); background: rgba(255,255,255,0.02); }
                .crewai-tab-btn.active { color: var(--accent); background: rgba(0, 242, 254, 0.05); border-color: rgba(0, 242, 254, 0.2); font-weight: 600; }
                
                .crewai-tab-content { background: rgba(255,255,255,0.005); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 18px 20px; font-size: 11px; line-height: 1.6; color: var(--text-secondary); max-height: 380px; overflow-y: auto; overflow-x: hidden; width: 100%; max-width: 100%; box-sizing: border-box; word-break: break-word; overflow-wrap: break-word; }
                .crewai-tab-content::-webkit-scrollbar { width: 5px; }
                .crewai-tab-content::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.15); border-radius: 4px; }
                .crewai-tab-content h3 { font-size: 13px; font-weight: 700; color: var(--text-primary); margin-top: 0; margin-bottom: 8px; border-bottom: 1px solid rgba(255,255,255,0.05); padding-bottom: 4px; }
                .crewai-tab-content ul, .crewai-tab-content ol { padding-left: 18px; margin: 8px 0; }
                .crewai-tab-content li { margin-bottom: 4px; }
                .crewai-tab-content p { margin: 6px 0; }
                .crewai-tab-content strong { color: var(--text-primary); }
                .crewai-tab-content hr { border: 0; border-top: 1px solid rgba(255,255,255,0.05); margin: 10px 0; }
                
                .badge-simulated { background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.2); color: #f59e0b; padding: 2px 6px; border-radius: 50px; font-size: 9px; font-weight: 700; text-transform: uppercase; }
                .badge-live { background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.2); color: #10b981; padding: 2px 6px; border-radius: 50px; font-size: 9px; font-weight: 700; text-transform: uppercase; }
            `;
            document.head.appendChild(style);
        }

        container.innerHTML = `
            <div class="crewai-panel glass-box">
                <div class="crewai-header">
                    <div class="crewai-title-group">
                        <i data-lucide="users" style="color: var(--accent); width: 16px; height: 16px;"></i>
                        <h6 style="font-size:11px; font-weight:700; text-transform:uppercase; color:var(--text-primary); letter-spacing:0.5px; margin:0;">AI Stock Intelligence Crew</h6>
                    </div>
                    <div class="crewai-keys-group">
                        <input type="password" class="crewai-key-input" id="crewai-openai-key" placeholder="OpenAI API Key..." title="Your OpenAI API Key is stored securely in localStorage">
                        <input type="password" class="crewai-key-input" id="crewai-exa-key" placeholder="Exa API Key..." title="Your Exa API Key is stored securely in localStorage">
                        <button type="button" class="crewai-run-btn" id="crewai-run-btn">
                            <i data-lucide="play" style="width: 12px; height: 12px;"></i> Run Research Crew
                        </button>
                    </div>
                </div>

                <div class="crewai-terminal hide" id="crewai-terminal"></div>

                <div class="crewai-results-box hide" id="crewai-results-box">
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <span style="font-size:10px; font-weight:700; color:var(--text-secondary); text-transform:uppercase; letter-spacing:0.5px;">Crew Output Logs</span>
                        <span id="crewai-status-badge"></span>
                    </div>
                    <div class="crewai-tabs" id="crewai-tabs">
                        <button class="crewai-tab-btn" data-tab="stock_data_specialist">Price Data Specialist</button>
                        <button class="crewai-tab-btn" data-tab="financial_research_analyst">News & Sentiment</button>
                        <button class="crewai-tab-btn" data-tab="technical_stock_analyst">Technical Analysis</button>
                        <button class="crewai-tab-btn" data-tab="fundamentals_analyst">Fundamental Audit</button>
                        <button class="crewai-tab-btn" data-tab="financial_report_writer">Investment Brief</button>
                        <button class="crewai-tab-btn active" data-tab="stock_recommendation_analyst">Verdict Summary</button>
                    </div>
                    <div class="crewai-tab-content" id="crewai-tab-content"></div>
                </div>
            </div>
        `;

        lucide.createIcons();

        const openAiInput = document.getElementById("crewai-openai-key");
        const exaInput = document.getElementById("crewai-exa-key");
        const runBtn = document.getElementById("crewai-run-btn");
        const terminal = document.getElementById("crewai-terminal");
        const resultsBox = document.getElementById("crewai-results-box");
        const statusBadge = document.getElementById("crewai-status-badge");
        const tabContent = document.getElementById("crewai-tab-content");
        const tabsContainer = document.getElementById("crewai-tabs");

        if (openAiInput) openAiInput.value = localStorage.getItem("openai_api_key") || "";
        if (exaInput) exaInput.value = localStorage.getItem("exa_api_key") || "";

        function logToTerminal(message, type = "info") {
            const line = document.createElement("div");
            line.className = `terminal-line ${type}`;
            const time = new Date().toLocaleTimeString();
            line.textContent = `[${time}] ${message}`;
            terminal.appendChild(line);
            terminal.scrollTop = terminal.scrollHeight;
        }

        function renderTabContent(tabName, rawMarkdown) {
            if (!tabContent) return;
            if (!rawMarkdown) {
                tabContent.innerHTML = `<p style="color:var(--text-muted);">No output available for this agent.</p>`;
                return;
            }
            try {
                if (typeof marked !== "undefined" && typeof marked.parse === "function") {
                    tabContent.innerHTML = marked.parse(rawMarkdown);
                } else {
                    tabContent.innerHTML = `<pre style="white-space: pre-wrap; font-family:inherit; font-size:11px; color:var(--text-secondary);">${rawMarkdown}</pre>`;
                }
            } catch (err) {
                console.error("Markdown parsing failed:", err);
                tabContent.innerHTML = `<pre style="white-space: pre-wrap; font-family:inherit; font-size:11px; color:var(--text-secondary);">${rawMarkdown}</pre>`;
            }
        }

        if (tabsContainer) {
            tabsContainer.querySelectorAll(".crewai-tab-btn").forEach(btn => {
                btn.addEventListener("click", () => {
                    tabsContainer.querySelectorAll(".crewai-tab-btn").forEach(b => b.classList.remove("active"));
                    btn.classList.add("active");
                    const tabKey = btn.dataset.tab;
                    renderTabContent(tabKey, resultsBox.crewOutputs ? resultsBox.crewOutputs[tabKey] : "");
                });
            });
        }

        if (runBtn) {
            runBtn.addEventListener("click", async () => {
                const rawOpenaiKey = openAiInput.value.trim();
                const rawExaKey = exaInput.value.trim();

                if (rawOpenaiKey) localStorage.setItem("openai_api_key", rawOpenaiKey);
                else localStorage.removeItem("openai_api_key");

                if (rawExaKey) localStorage.setItem("exa_api_key", rawExaKey);
                else localStorage.removeItem("exa_api_key");

                const hasLocalKeys = !!(rawOpenaiKey && rawExaKey);
                const openaiKey = rawOpenaiKey || (window.serverHasOpenaiKey ? "SERVER_KEY" : "");
                const exaKey = rawExaKey || (window.serverHasExaKey ? "SERVER_KEY" : "");

                runBtn.disabled = true;
                terminal.classList.remove("hide");
                terminal.innerHTML = "";
                resultsBox.classList.add("hide");

                logToTerminal(`Initializing Stock Intelligence Crew for ${etf.ticker}...`, "system");
                if (openaiKey && exaKey) {
                    if (hasLocalKeys) {
                        logToTerminal("Local API credentials detected. Triggering live CrewAI execution...", "info");
                    } else {
                        logToTerminal("Server-side environment API credentials detected. Triggering live CrewAI execution...", "info");
                    }
                } else {
                    logToTerminal("No API keys detected (local or server-side). Falling back to simulation demo mode...", "info");
                }

                let step = 1;
                const progressInterval = setInterval(() => {
                    if (step === 1) {
                        logToTerminal("Activating Stock Data Specialist (Scraping Yahoo Finance)...", "agent");
                    } else if (step === 2) {
                        logToTerminal("Extracting price metrics, daily limits, and market capitalization...", "info");
                    } else if (step === 3) {
                        logToTerminal("Activating Financial Research Analyst (Consulting Exa search engines)...", "agent");
                    } else if (step === 4) {
                        logToTerminal("Aggregating news, earnings signals, and financial sentiments...", "info");
                    } else if (step === 5) {
                        logToTerminal("Activating Technical Stock Analyst (Oscillators & Indicators audit)...", "agent");
                    } else if (step === 6) {
                        logToTerminal("Analyzing 50-day/200-day moving averages, RSI, and MACD indicators...", "info");
                    } else if (step === 7) {
                        logToTerminal("Activating Fundamentals Analyst (Chartered balance sheet review)...", "agent");
                    } else if (step === 8) {
                        logToTerminal("Auditing Interest Coverage ratios, Debt-to-Equity structures, and capital allocation...", "info");
                    } else if (step === 9) {
                        logToTerminal("Activating Financial Report Writer (Consolidating logs)...", "agent");
                    } else if (step === 10) {
                        logToTerminal("Writing Markdown structured investment report...", "info");
                    } else if (step === 11) {
                        logToTerminal("Activating Stock Recommendation Analyst (Running verdict logic)...", "agent");
                    } else if (step === 12) {
                        logToTerminal("Drafting final recommendation, catalysts, risk buffers, and time horizons...", "info");
                    }
                    step++;
                }, 1000);

                try {
                    const response = await fetch("/api/crewai/run", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            ticker: etf.ticker,
                            openaiApiKey: openaiKey,
                            exaApiKey: exaKey
                        })
                    });

                    clearInterval(progressInterval);

                    if (!response.ok) {
                        const errData = await response.json();
                        throw new Error(errData.error || `HTTP ${response.status}`);
                    }

                    const result = await response.json();
                    
                    if (result.error) {
                        logToTerminal(`Live execution failed: ${result.error}`, "system");
                        logToTerminal("Displaying pre-compiled simulation demo...", "warning");
                    } else {
                        logToTerminal("CrewAI workflow completed successfully. Packaging results...", "success");
                    }

                    statusBadge.className = result.isSimulated ? "badge-simulated" : "badge-live";
                    statusBadge.textContent = result.isSimulated ? "Simulation Demo" : "Live Crew Execution";

                    resultsBox.crewOutputs = {
                        stock_data_specialist: result.stock_data_specialist || "",
                        financial_research_analyst: result.financial_research_analyst || "",
                        technical_stock_analyst: result.technical_stock_analyst || "",
                        fundamentals_analyst: result.fundamentals_analyst || "",
                        financial_report_writer: result.financial_report_writer || result.final_result || "",
                        stock_recommendation_analyst: result.stock_recommendation_analyst || ""
                    };

                    const defaultTabBtn = tabsContainer.querySelector('[data-tab="stock_recommendation_analyst"]');
                    if (defaultTabBtn) {
                        tabsContainer.querySelectorAll(".crewai-tab-btn").forEach(b => b.classList.remove("active"));
                        defaultTabBtn.classList.add("active");
                        renderTabContent("stock_recommendation_analyst", resultsBox.crewOutputs.stock_recommendation_analyst);
                    }

                    resultsBox.classList.remove("hide");
                    lucide.createIcons();

                } catch (err) {
                    clearInterval(progressInterval);
                    logToTerminal(`Execution failed: ${err.message}`, "system");
                    console.error("CrewAI run failed:", err);
                } finally {
                    runBtn.disabled = false;
                }
            });
        }
    }

    function initRegistryEventListeners() {
        // --- ADD ETF MODAL LISTENERS ---
        const addEtfTriggerBtn = document.getElementById("add-etf-trigger-btn");
        const addEtfModal = document.getElementById("add-etf-modal");
        const btnCloseAddEtf = document.getElementById("btn-close-add-etf");
        const formAddEtf = document.getElementById("form-add-etf");
        const addEtfStatus = document.getElementById("add-etf-status");

        if (addEtfTriggerBtn && addEtfModal) {
            addEtfTriggerBtn.addEventListener("click", () => {
                addEtfModal.classList.remove("hide");
                if (addEtfStatus) addEtfStatus.style.display = "none";
                if (formAddEtf) formAddEtf.reset();
            });
        }

        if (btnCloseAddEtf && addEtfModal) {
            btnCloseAddEtf.addEventListener("click", () => {
                addEtfModal.classList.add("hide");
            });
        }

        if (addEtfModal) {
            addEtfModal.addEventListener("click", (e) => {
                if (e.target === addEtfModal) {
                    addEtfModal.classList.add("hide");
                }
            });
        }

        if (formAddEtf) {
            formAddEtf.addEventListener("submit", async (e) => {
                e.preventDefault();
                if (addEtfStatus) {
                    addEtfStatus.style.display = "block";
                    addEtfStatus.className = "auth-status-msg info";
                    addEtfStatus.style.background = "rgba(14, 165, 233, 0.1)";
                    addEtfStatus.style.border = "1px solid rgba(14, 165, 233, 0.3)";
                    addEtfStatus.style.color = "#38bdf8";
                    addEtfStatus.textContent = "Processing and seeding price history... Please wait.";
                }

                const ticker = document.getElementById("new-etf-ticker").value.trim().toUpperCase();
                const name = document.getElementById("new-etf-name").value.trim();
                const issuer = document.getElementById("new-etf-issuer").value.trim();
                const assetClass = document.getElementById("new-etf-class").value;
                const risk = document.getElementById("new-etf-risk").value;
                const ter = parseFloat(document.getElementById("new-etf-ter").value);
                const yieldVal = parseFloat(document.getElementById("new-etf-yield").value);
                const inception = document.getElementById("new-etf-inception").value;
                const startPrice = parseFloat(document.getElementById("new-etf-startprice").value);
                const desc = document.getElementById("new-etf-desc").value.trim();

                if (!ticker || !name || !issuer || isNaN(ter) || isNaN(yieldVal) || !inception || isNaN(startPrice)) {
                    if (addEtfStatus) {
                        addEtfStatus.style.background = "rgba(239, 68, 68, 0.1)";
                        addEtfStatus.style.border = "1px solid rgba(239, 68, 68, 0.3)";
                        addEtfStatus.style.color = "#f87171";
                        addEtfStatus.textContent = "Please fill in all required fields with valid values.";
                    }
                    return;
                }

                if (etfs.some(x => x.ticker === ticker)) {
                    if (addEtfStatus) {
                        addEtfStatus.style.background = "rgba(239, 68, 68, 0.1)";
                        addEtfStatus.style.border = "1px solid rgba(239, 68, 68, 0.3)";
                        addEtfStatus.style.color = "#f87171";
                        addEtfStatus.textContent = `An ETF with ticker ${ticker} already exists.`;
                    }
                    return;
                }

                // Generate Mock Holdings
                const mockHoldings = [
                    { name: "Holding A", weight: 25.0 },
                    { name: "Holding B", weight: 18.0 },
                    { name: "Holding C", weight: 15.0 },
                    { name: "Holding D", weight: 12.0 },
                    { name: "Holding E", weight: 10.0 },
                    { name: "Holding F", weight: 8.0 },
                    { name: "Holding G", weight: 5.0 },
                    { name: "Holding H", weight: 4.0 },
                    { name: "Holding I", weight: 2.0 },
                    { name: "Holding J", weight: 1.0 }
                ];

                // Generate weekday trading price history
                const history = [];
                const historyDates = [];
                let price = startPrice;
                const today = new Date();
                const inceptionDate = new Date(inception);
                let current = new Date(inceptionDate);
                
                while (current <= today) {
                    const day = current.getDay();
                    if (day !== 0 && day !== 6) {
                        history.push(parseFloat(price.toFixed(2)));
                        historyDates.push(current.toISOString().split('T')[0]);
                        price = price * (1 + 0.0005 + (Math.random() - 0.5) * 0.01);
                    }
                    current.setDate(current.getDate() + 1);
                }

                const newEtfObj = {
                    ticker,
                    name,
                    issuer,
                    assetClass,
                    risk,
                    ter,
                    yield: yieldVal,
                    inception,
                    startPrice,
                    description: desc || `Custom fund tracking ${assetClass} benchmark index.`,
                    holdings: mockHoldings,
                    history: history,
                    historyDates: historyDates,
                    needsDbHistoryFetch: false
                };

                const currentP = history[history.length - 1] || startPrice;
                const d30 = history[history.length - 21] || startPrice;
                const d90 = history[history.length - 63] || startPrice;
                const d180 = history[history.length - 126] || startPrice;

                newEtfObj.r30 = parseFloat(((currentP - d30) / d30 * 100).toFixed(2));
                newEtfObj.r90 = parseFloat(((currentP - d90) / d90 * 100).toFixed(2));
                newEtfObj.r180 = parseFloat(((currentP - d180) / d180 * 100).toFixed(2));
                newEtfObj.rYtd = calculateYtdReturn(newEtfObj);
                if (history.length >= 250) {
                    const d250 = history[history.length - 250];
                    newEtfObj.r250 = parseFloat(((currentP - d250) / d250 * 100).toFixed(2));
                } else {
                    newEtfObj.r250 = null;
                }

                let cloudSaveSuccess = false;
                if (isDbAvailable()) {
                    try {
                        const supabaseClient = getSupabaseClient();
                        const { error: metaError } = await supabaseClient
                            .from('etfs')
                            .insert([{
                                ticker,
                                name,
                                issuer,
                                asset_class: assetClass,
                                risk,
                                ter,
                                yield: yieldVal,
                                inception,
                                description: newEtfObj.description,
                                payout_frequency: "Quarterly",
                                payout_months: "Mar | Jun | Sep | Dec"
                            }]);

                        if (metaError) throw metaError;

                        const dbHoldings = mockHoldings.map(h => ({
                            etf_ticker: ticker,
                            holding_name: h.name,
                            weight: h.weight
                        }));
                        const { error: holdError } = await supabaseClient
                            .from('etf_holdings')
                            .insert(dbHoldings);

                        if (holdError) throw holdError;

                        const priceRecords = [];
                        let pCurrent = new Date(inceptionDate);
                        let pIdx = 0;
                        while (pCurrent <= today) {
                            const day = pCurrent.getDay();
                            if (day !== 0 && day !== 6) {
                                if (pIdx < history.length) {
                                    priceRecords.push({
                                        etf_ticker: ticker,
                                        trading_date: pCurrent.toISOString().split('T')[0],
                                        close_price: history[pIdx]
                                    });
                                    pIdx++;
                                }
                            }
                            pCurrent.setDate(pCurrent.getDate() + 1);
                        }

                        for (let i = 0; i < priceRecords.length; i += 200) {
                            const batch = priceRecords.slice(i, i + 200);
                            const { error: priceError } = await supabaseClient
                                .from('etf_price_history')
                                .insert(batch);
                            if (priceError) throw priceError;
                        }

                        cloudSaveSuccess = true;
                    } catch (err) {
                        console.warn("[warning] Failed to sync custom ETF to cloud database:", err.message || err);
                    }
                }

                etfs.push(newEtfObj);

                const localCustoms = JSON.parse(localStorage.getItem("custom_registry_etfs") || "[]");
                localCustoms.push(newEtfObj);
                localStorage.setItem("custom_registry_etfs", JSON.stringify(localCustoms));

                populateIssuerDropdowns();
                populateBuilderSelectOptions();
                
                const statEl = document.getElementById("stat-etfs-count");
                const explorerEl = document.getElementById("explorer-etfs-count");
                if (statEl) statEl.setAttribute("data-target", etfs.length.toString());
                if (explorerEl) explorerEl.textContent = etfs.length.toString();

                if (addEtfStatus) {
                    addEtfStatus.style.background = "rgba(16, 185, 129, 0.1)";
                    addEtfStatus.style.border = "1px solid rgba(16, 185, 129, 0.3)";
                    addEtfStatus.style.color = "#34d399";
                    addEtfStatus.textContent = cloudSaveSuccess 
                        ? `Success! ${ticker} was successfully saved and synced to the cloud database.`
                        : `Success! ${ticker} was saved locally in your sandbox registry.`;
                }

                setTimeout(() => {
                    addEtfModal.classList.add("hide");
                    renderEtfCards();
                }, 1500);
            });
        }
    }

    function generateISOTradingDates(count) {
        const dates = [];
        let current = new Date(chartAnchorDate);
        while (dates.length < count) {
            const day = current.getDay();
            if (day !== 0 && day !== 6) { // Skip Sat and Sun
                const yyyy = current.getFullYear();
                const mm = String(current.getMonth() + 1).padStart(2, '0');
                const dd = String(current.getDate()).padStart(2, '0');
                dates.push(`${yyyy}-${mm}-${dd}`);
            }
            current.setDate(current.getDate() - 1);
        }
        return dates.reverse();
    }

    function getFilteredSortedEtfs() {
        const query = searchInput ? searchInput.value.toLowerCase() : "";
        const riskVal = riskSelect.value;
        const issuerVal = issuerSelect.value;
        const sortVal = sortSelect.value;

        const filtered = etfs.filter(etf => {
            const matchesQuery = etf.ticker.toLowerCase().includes(query) ||
                etf.name.toLowerCase().includes(query) ||
                etf.issuer.toLowerCase().includes(query);
            const matchesClass = activeClassFilter === "all" || etf.assetClass === activeClassFilter;
            const matchesRisk = riskVal === "all" || etf.risk === riskVal;
            const matchesIssuer = issuerVal === "all" || etf.issuer === issuerVal;

            return matchesQuery && matchesClass && matchesRisk && matchesIssuer;
        });

        filtered.sort((a, b) => {
            if (sortVal === "ticker-asc") return a.ticker.localeCompare(b.ticker);
            if (sortVal === "yield-desc") return b.yield - a.yield;
            if (sortVal === "ter-asc") return a.ter - b.ter;
            if (sortVal === "r30-desc") return (b.r30 ?? -Infinity) - (a.r30 ?? -Infinity);
            if (sortVal === "r90-desc") return (b.r90 ?? -Infinity) - (a.r90 ?? -Infinity);
            if (sortVal === "r180-desc") return (b.r180 ?? -Infinity) - (a.r180 ?? -Infinity);
            if (sortVal === "rYtd-desc") return (b.rYtd ?? -Infinity) - (a.rYtd ?? -Infinity);
            if (sortVal === "r250-desc") return (b.r250 ?? -Infinity) - (a.r250 ?? -Infinity);
            return 0;
        });

        return filtered;
    }

    async function downloadHistoricalData(granularity) {
        const filteredList = getFilteredSortedEtfs();
        
        if (filteredList.length === 0) {
            alert(`No ETFs match the active asset class: ${activeClassFilter === 'all' ? 'All' : activeClassFilter}.`);
            return;
        }

        const btnId = granularity === "daily" ? "download-daily-btn" : "download-monthly-btn";
        const btn = document.getElementById(btnId);
        const originalHtml = btn ? btn.innerHTML : "";
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `<i class="spinner" style="display:inline-block; width:12px; height:12px; border:2px solid currentColor; border-top-color:transparent; border-radius:50%; animation:spin 1s linear infinite; margin-right:6px;"></i> Loading...`;
        }

        try {
            await Promise.all(filteredList.map(etf => ensureEtfHistoryLoaded(etf.ticker)));

            const targetEtfs = filteredList.filter(etf => etf.history && etf.history.length >= 250);

            if (targetEtfs.length === 0) {
                alert(`No ETFs with sufficient history (>= 250 days) match the active asset class: ${activeClassFilter === 'all' ? 'All' : activeClassFilter}.`);
                return;
            }

            const length = 252; // 12 months of trading days (inline with Filtered ETF Monthly Performance Matrix)
            const dateLabels = generateISOTradingDates(length);

            let csvContent = "Date," + targetEtfs.map(e => e.ticker).join(",") + "\n";

            if (granularity === "daily") {
                for (let d = 0; d < length; d++) {
                    const rowDate = dateLabels[d];
                    const rowPrices = targetEtfs.map(etf => {
                        const histIdx = Math.max(0, etf.history.length - length + d);
                        const price = etf.history[histIdx];
                        return price !== undefined && !isNaN(price) ? price.toFixed(2) : "0.00";
                    });
                    csvContent += rowDate + "," + rowPrices.join(",") + "\n";
                }
            } else if (granularity === "monthly") {
                // Align monthly export prices exactly with the monthly intervals used in the performance matrix
                // The performance matrix uses 12 hardcoded periods corresponding to indices:
                // Jun 2025 (d = 21), Jul 2025 (d = 42), ..., May 2026 (d = 251)
                // We also include index 0 (start of Jun 2025 / end of May 2025) as the baseline start price,
                // so that returns can be calculated relative to it.
                const monthsDataIndices = [0, 21, 42, 63, 84, 105, 126, 147, 168, 189, 210, 231, 251];
                monthsDataIndices.forEach(idx => {
                    const rowDate = dateLabels[idx];
                    const rowPrices = targetEtfs.map(etf => {
                        const histIdx = Math.max(0, etf.history.length - length + idx);
                        const price = etf.history[histIdx];
                        return price !== undefined && !isNaN(price) ? price.toFixed(2) : "0.00";
                    });
                    csvContent += rowDate + "," + rowPrices.join(",") + "\n";
                });
            }

            const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.setAttribute("href", url);
            link.setAttribute("download", `jse_etf_historical_${granularity}_12m.csv`);
            link.style.visibility = 'hidden';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        } catch (err) {
            console.error("Historical export failed:", err);
            alert("An error occurred while exporting historical data.");
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = originalHtml;
            }
        }
    }

    async function downloadPerformanceMatrix() {
        const filteredList = getFilteredSortedEtfs();
        
        if (filteredList.length === 0) {
            alert("No ETFs match the current filters.");
            return;
        }

        const btn = document.getElementById("download-matrix-btn");
        const originalHtml = btn ? btn.innerHTML : "";
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `<i class="spinner" style="display:inline-block; width:12px; height:12px; border:2px solid currentColor; border-top-color:transparent; border-radius:50%; animation:spin 1s linear infinite; margin-right:6px;"></i> Loading...`;
        }

        try {
            await Promise.all(filteredList.map(etf => ensureEtfHistoryLoaded(etf.ticker)));

            const targetEtfs = filteredList.filter(etf => etf.history && etf.history.length >= 250);

            if (targetEtfs.length === 0) {
                alert("No ETFs with sufficient history (>= 250 days) match the current filters.");
                return;
            }

            const headerLabels = ["Jun 2025", "Jul 2025", "Aug 2025", "Sep 2025", "Oct 2025", "Nov 2025", "Dec 2025", "Jan 2026", "Feb 2026", "Mar 2026", "Apr 2026", "May 2026"];
            
            let csvContent = "Ticker,Fund Name,Asset Class,Issuer,1-Yr Return," + headerLabels.join(",") + "\n";
            
            targetEtfs.forEach(etf => {
                const prices = etf.history;
                const L = prices.length;
                const monthsData = [
                    { start: Math.max(0, L - 252), end: Math.max(0, L - 231) },
                    { start: Math.max(0, L - 231), end: Math.max(0, L - 210) },
                    { start: Math.max(0, L - 210), end: Math.max(0, L - 189) },
                    { start: Math.max(0, L - 189), end: Math.max(0, L - 168) },
                    { start: Math.max(0, L - 168), end: Math.max(0, L - 147) },
                    { start: Math.max(0, L - 147), end: Math.max(0, L - 126) },
                    { start: Math.max(0, L - 126), end: Math.max(0, L - 105) },
                    { start: Math.max(0, L - 105), end: Math.max(0, L - 84) },
                    { start: Math.max(0, L - 84), end: Math.max(0, L - 63) },
                    { start: Math.max(0, L - 63), end: Math.max(0, L - 42) },
                    { start: Math.max(0, L - 42), end: Math.max(0, L - 21) },
                    { start: Math.max(0, L - 21), end: L - 1 }
                ];

                const yRet = etf.r250;
                const yChangeText = yRet !== null && yRet !== undefined ? `${yRet > 0 ? '+' : ''}${yRet.toFixed(1)}%` : "-";
                
                let row = `"${etf.ticker}","${etf.name.replace(/"/g, '""')}","${etf.assetClass}","${etf.issuer}","${yChangeText}"`;
                
                monthsData.forEach(m => {
                    const startPrice = prices[m.start];
                    const endPrice = prices[m.end];
                    const ret = ((endPrice - startPrice) / startPrice) * 100;
                    const changeText = `${ret > 0 ? '+' : ''}${ret.toFixed(2)}%`;
                    row += `,"${changeText}"`;
                });
                
                csvContent += row + "\n";
            });

            const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.setAttribute("href", url);
            link.setAttribute("download", `jse_etf_performance_matrix.csv`);
            link.style.visibility = 'hidden';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        } catch (err) {
            console.error("Matrix export failed:", err);
            alert("An error occurred while exporting the performance matrix.");
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = originalHtml;
            }
        }
    }


    async function fetchIssuerRatingsFromGemini(apiKey, issuerVal, issuerEtfs) {
        const etfListText = issuerEtfs.map(e => {
            return `Ticker: ${e.ticker} | Name: ${e.name} | Asset Class: ${e.assetClass} | TER Fee: ${e.ter}% | Yield: ${e.yield}% | 1-Yr Return: ${e.r250 !== null ? e.r250 + '%' : 'N/A'} | Risk: ${e.risk}`;
        }).join("\n");

        const prompt = `You are a professional JSE financial investment analyst.
Analyze and rate the following JSE ETFs issued by ${issuerVal}:

${etfListText}

Generate a premium, professional report rating these specific tickers. Follow these structural guidelines:
1. Provide a general summary paragraph evaluating the issuer's product suite (e.g., pricing, tracking efficiency, and unique strengths/weaknesses).
2. For each ETF, assign a clear grade rating (e.g., A+, A, B, C+, C, D) and write a single highly compelling evidence statement (max 40 words) justifying that grade based on its TER fee, distribution yield, risk level, or 1-year cumulative return.

FORMATTING RULES:
- Use clean, structured HTML.
- Do NOT use markdown code ticks like \`\`\`html or \`\`\`. Output raw HTML content directly.
- The summary evaluation must be enclosed in a div with class "ratings-summary-box" style="margin-bottom:18px; padding:14px; background:rgba(255,255,255,0.02); border:1px solid var(--border-color); border-radius:var(--radius-sm); font-size:12px; line-height:1.6; color:var(--text-secondary);".
- Wrap the ticker rating cards in a CSS grid with class "ratings-grid" (two columns on large viewports).
- Each ticker card should be a div with class "rating-card glass-box" style="padding:16px; border:1px solid var(--border-color); border-radius:var(--radius-sm); background:rgba(0,0,0,0.1); display:flex; flex-direction:column; gap:8px;".
- Card Title structure:
  <div style="display:flex; justify-content:space-between; align-items:center;">
     <strong style="color:var(--text-primary); font-size:12px;">TICKER - Fund Name</strong>
     <span class="rating-grade-badge" style="padding:2px 8px; border-radius:4px; font-weight:800; font-size:11px; background:[gradient based on grade]; color:[color matching grade];">GRADE</span>
  </div>
  - Use these background/color pairings for grades:
    - A+/A: background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); color: #34d399;
    - B+/B: background: rgba(59, 130, 246, 0.15); border: 1px solid rgba(59, 130, 246, 0.3); color: #60a5fa;
    - C+/C: background: rgba(245, 158, 11, 0.15); border: 1px solid rgba(245, 158, 11, 0.3); color: #fbbf24;
    - D: background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.3); color: #f87171;
- In each card, provide the "Compelling Evidence" as a paragraph style="font-size:11px; color:var(--text-secondary); margin:0; line-height:1.5;" starting with a bold prefix "Compelling Evidence:".
- Keep the writing extremely professional, factual, and quantitative.`;

        const response = await fetch(`https://generativelanguage.googleapis.com/v1/models/gemini-3.6-flash:generateContent?key=${apiKey}`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                contents: [{
                    parts: [{ text: prompt }]
                }]
            })
        });

        if (!response.ok) {
            const errData = await response.json();
            throw new Error(errData.error?.message || `HTTP error ${response.status}`);
        }

        const data = await response.json();
        let resultText = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!resultText) {
            throw new Error("Empty response received from Gemini.");
        }

        resultText = resultText.replace(/^\s*```html/i, "").replace(/^\s*```/i, "").replace(/```\s*$/i, "").trim();
        return resultText;
    }

    function generateLocalHeuristicIssuerRatings(issuerVal, issuerEtfs) {
        let cardsHtml = "";
        let totalScore = 0;

        issuerEtfs.forEach(etf => {
            let score = 6.0; // base score
            
            // Fee adjustment
            const ter = etf.ter || 0.3;
            if (ter < 0.25) score += 1.5;
            else if (ter < 0.5) score += 0.5;
            else if (ter > 0.8) score -= 1.5;

            // Yield adjustment
            const yld = etf.yield || 0.0;
            if (yld > 5.0) score += 1.5;
            else if (yld > 3.0) score += 0.8;

            // Performance adjustment
            const r250 = etf.r250;
            if (r250 !== null && r250 !== undefined) {
                if (r250 > 15.0) score += 1.5;
                else if (r250 > 5.0) score += 0.5;
                else if (r250 < -5.0) score -= 1.5;
            }

            // Bound score
            score = Math.max(1.0, Math.min(10.0, score));
            totalScore += score;

            // Determine Grade
            let grade = "C";
            let colorStyle = "background: rgba(245,158,11,0.15); border: 1px solid rgba(245,158,11,0.3); color: #fbbf24;";
            if (score >= 9.0) {
                grade = "A+";
                colorStyle = "background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); color: #34d399;";
            } else if (score >= 8.0) {
                grade = "A";
                colorStyle = "background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); color: #34d399;";
            } else if (score >= 7.0) {
                grade = "B+";
                colorStyle = "background: rgba(59, 130, 246, 0.15); border: 1px solid rgba(59, 130, 246, 0.3); color: #60a5fa;";
            } else if (score >= 6.0) {
                grade = "B";
                colorStyle = "background: rgba(59, 130, 246, 0.15); border: 1px solid rgba(59, 130, 246, 0.3); color: #60a5fa;";
            } else if (score >= 5.0) {
                grade = "C+";
                colorStyle = "background: rgba(245,158,11,0.15); border: 1px solid rgba(245,158,11,0.3); color: #fbbf24;";
            } else if (score < 4.0) {
                grade = "D";
                colorStyle = "background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.3); color: #f87171;";
            }

            // Evidence construction
            let evidence = "";
            if (grade.startsWith("A")) {
                evidence = `Backed by highly competitive annual management fees (TER: ${ter.toFixed(2)}%) and a solid 1-year cumulative return of ${r250 !== null ? r250.toFixed(1) + '%' : 'stable price performance'}, providing cost-efficient exposure to JSE ${etf.assetClass} benchmarks.`;
            } else if (grade.startsWith("B")) {
                evidence = `Offers healthy diversification across ${etf.assetClass} holdings, delivering a solid yield of ${yld.toFixed(2)}% that supports stable capital generation with moderate risk characteristics.`;
            } else if (grade.startsWith("C")) {
                evidence = `Moderate risk-return profile with TER fee of ${ter.toFixed(2)}% and annual dividend yield of ${yld.toFixed(2)}%. Performance is constrained by recent macro conditions in the underlying constituents.`;
            } else {
                evidence = `Constrained by higher operating expense ratios (TER: ${ter.toFixed(2)}%) and high volatility in 1-year return margins. Diversification offsets are recommended to manage downside risk.`;
            }

            cardsHtml += `
                <div class="rating-card glass-box" style="padding:16px; border:1px solid var(--border-color); border-radius:var(--radius-sm); background:rgba(0,0,0,0.1); display:flex; flex-direction:column; gap:8px;">
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <strong style="color:var(--text-primary); font-size:12px;">${etf.ticker} - ${etf.name}</strong>
                        <span class="rating-grade-badge" style="padding:2px 8px; border-radius:4px; font-weight:800; font-size:11px; ${colorStyle}">${grade}</span>
                    </div>
                    <p style="font-size:11px; color:var(--text-secondary); margin:0; line-height:1.5;">
                        <strong>Compelling Evidence:</strong> ${evidence}
                    </p>
                </div>
            `;
        });

        // Summary box evaluation
        const avgScore = totalScore / issuerEtfs.length;
        let avgGrade = "B";
        if (avgScore >= 8.5) avgGrade = "A";
        else if (avgScore >= 6.5) avgGrade = "B";
        else if (avgScore >= 4.5) avgGrade = "C";
        else avgGrade = "D";

        const summaryHtml = `
            <div class="ratings-summary-box" style="margin-bottom:18px; padding:14px; background:rgba(255,255,255,0.02); border:1px solid var(--border-color); border-radius:var(--radius-sm); font-size:12px; line-height:1.6; color:var(--text-secondary);">
                <i data-lucide="shield-check" style="width:16px; height:16px; color:var(--accent); display:inline-block; vertical-align:middle; margin-right:6px;"></i>
                <strong>Issuer evaluation audit:</strong> ${issuerVal} holds a computed average grade of <strong>${avgGrade}</strong> across its fund suite. These rankings represent automated risk-adjusted audits of fees, payouts, and trailing historical growth patterns.
            </div>
        `;

        return `
            ${summaryHtml}
            <div class="ratings-grid" style="display:grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap:16px; margin-top:12px;">
                ${cardsHtml}
            </div>
        `;
    }

    function updateIssuerAiRatingPanel(issuerVal) {
        const ratingSection = document.getElementById("issuer-ai-rating-section");
        if (!ratingSection) return;

        if (!issuerVal || issuerVal === "all") {
            ratingSection.innerHTML = "";
            ratingSection.style.display = "none";
            return;
        }

        ratingSection.style.display = "block";

        // Get all ETFs matching this issuer (irrespective of asset class)
        const issuerEtfs = etfs.filter(e => e.issuer.toLowerCase() === issuerVal.toLowerCase());
        
        if (issuerEtfs.length === 0) {
            ratingSection.innerHTML = `
                <div class="sankey-ai-analyst-wrapper glass-box" style="margin-top: 16px; padding: 24px; display:flex; flex-direction:column; gap:12px; width: 100%;">
                    <p style="color:var(--text-muted); font-size:11px; text-align:center; margin:0;">
                        No ETFs found for issuer: ${issuerVal}
                    </p>
                </div>
            `;
            return;
        }

        // Render basic panel container
        ratingSection.innerHTML = `
            <div class="sankey-ai-analyst-wrapper glass-box" id="issuer-ai-rating-wrapper" style="margin-top: 16px; padding: 24px; display:flex; flex-direction:column; gap:12px; width: 100%;">
                <div class="ai-analyst-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                    <div class="ai-analyst-title-group" style="display:flex; align-items:center; gap:8px;">
                        <i data-lucide="sparkles" class="ai-sparkles-icon"></i>
                        <h6 style="font-size:11px; font-weight:700; text-transform:uppercase; color:var(--text-primary); letter-spacing:0.5px; margin:0;">Issuer Ticker AI Ratings: ${issuerVal}</h6>
                    </div>
                    <div class="ai-analyst-actions" style="display:flex; align-items:center; gap:8px;">
                        <input type="password" class="gemini-key-input" id="issuer-rating-gemini-key" placeholder="Enter Gemini Key..." title="Your API key is saved locally in your browser's localStorage">
                        <button type="button" class="ai-analyze-btn" id="issuer-rating-ai-btn">
                            <i data-lucide="cpu" style="width: 12px; height: 12px;"></i> Rate Tickers
                        </button>
                    </div>
                </div>
                <div class="ai-analyst-result-box" style="margin-top: 10px;">
                    <div class="ai-result-placeholder" id="issuer-rating-placeholder">
                        <i data-lucide="info" style="width: 13px; height: 13px;"></i>
                        <span>Click 'Rate Tickers' to analyze and rate funds managed by ${issuerVal} using AI recommendations.</span>
                    </div>
                    <div class="ai-result-content hide" id="issuer-rating-content"></div>
                    <div class="ai-result-loading hide" id="issuer-rating-loading">
                        <div class="sankey-spinner"></div>
                        <span>AI Rater is grading ${issuerVal} ETFs and analyzing performance drivers...</span>
                    </div>
                </div>
            </div>
        `;

        lucide.createIcons();

        const keyInput = document.getElementById("issuer-rating-gemini-key");
        const rateBtn = document.getElementById("issuer-rating-ai-btn");
        const placeholder = document.getElementById("issuer-rating-placeholder");
        const content = document.getElementById("issuer-rating-content");
        const loading = document.getElementById("issuer-rating-loading");

        // Sync stored key
        const storedKey = localStorage.getItem("gemini_api_key");
        if (storedKey && keyInput) {
            keyInput.value = storedKey;
        }

        if (keyInput) {
            keyInput.addEventListener("input", (e) => {
                const value = e.target.value.trim();
                if (typeof window.handleGeminiKeyChange === "function") {
                    window.handleGeminiKeyChange(value);
                } else {
                    if (value) {
                        localStorage.setItem("gemini_api_key", value);
                        const pKey = document.getElementById("portfolio-gemini-key");
                        const buildInput = document.getElementById("builder-gemini-key");
                        const rKey = document.getElementById("registry-gemini-key");
                        if (pKey) pKey.value = value;
                        if (buildInput) buildInput.value = value;
                        if (rKey) rKey.value = value;
                    } else {
                        localStorage.removeItem("gemini_api_key");
                    }
                }
            });
        }

        if (rateBtn) {
            rateBtn.addEventListener("click", async () => {
                const apiKey = keyInput ? keyInput.value.trim() : "";
                
                // Show loading
                if (placeholder) placeholder.classList.add("hide");
                if (content) content.classList.add("hide");
                if (loading) loading.classList.remove("hide");

                if (apiKey) {
                    try {
                        const reportHtml = await fetchIssuerRatingsFromGemini(apiKey, issuerVal, issuerEtfs);
                        if (loading) loading.classList.add("hide");
                        if (content) {
                            content.innerHTML = reportHtml;
                            content.classList.remove("hide");
                        }
                    } catch (err) {
                        console.error("[warning] Gemini rater failed, falling back to local heuristic:", err);
                        const fallbackHtml = generateLocalHeuristicIssuerRatings(issuerVal, issuerEtfs);
                        if (loading) loading.classList.add("hide");
                        if (content) {
                            content.innerHTML = `
                                <div style="font-size:10px; color:#f59e0b; background:rgba(245,158,11,0.08); padding:8px 12px; border:1px solid rgba(245,158,11,0.2); border-radius:var(--radius-sm); margin-bottom:12px; display:flex; align-items:center; gap:8px;">
                                    <i data-lucide="alert-triangle" style="width:12px; height:12px; flex-shrink:0;"></i>
                                    <span>Gemini Rater failed: ${err.message || err}. Displaying computed sandbox ratings.</span>
                                </div>
                                ${fallbackHtml}
                            `;
                            content.classList.remove("hide");
                            lucide.createIcons();
                        }
                    }
                } else {
                    // No key entered, run local heuristic instantly!
                    const fallbackHtml = generateLocalHeuristicIssuerRatings(issuerVal, issuerEtfs);
                    if (loading) loading.classList.add("hide");
                    if (content) {
                        content.innerHTML = `
                            <div style="font-size:10px; color:var(--text-muted); background:rgba(255,255,255,0.03); padding:8px 12px; border:1px solid var(--border-color); border-radius:var(--radius-sm); margin-bottom:12px; display:flex; align-items:center; gap:8px;">
                                <i data-lucide="info" style="width:12px; height:12px; flex-shrink:0; color:var(--accent);"></i>
                                <span>No Gemini API key provided. Displaying computed sandbox ratings. Enter an API key above for dynamic LLM ratings.</span>
                            </div>
                            ${fallbackHtml}
                        `;
                        content.classList.remove("hide");
                        lucide.createIcons();
                    }
                }
            });
        }
    }

    // --- AI HOLDINGS SIMILARITY & OVERLAP ANALYST ---
    function calculateHoldingsOverlap(universe, allocations) {
        const holdingsMap = {}; // stock name -> { etfWeights: {}, portfolioWeights: {}, totalPortfolioWeight: 0 }

        universe.forEach(etf => {
            const etfWeight = allocations[etf.ticker] || 0;
            if (etfWeight <= 0) return;

            if (etf.holdings && etf.holdings.length > 0) {
                let holdingSum = 0;
                etf.holdings.forEach(h => {
                    holdingSum += h.weight;
                    const portWeight = etfWeight * (h.weight / 100);

                    if (!holdingsMap[h.name]) {
                        holdingsMap[h.name] = { etfWeights: {}, portfolioWeights: {}, totalPortfolioWeight: 0 };
                    }
                    holdingsMap[h.name].etfWeights[etf.ticker] = h.weight;
                    holdingsMap[h.name].portfolioWeights[etf.ticker] = portWeight;
                    holdingsMap[h.name].totalPortfolioWeight += portWeight;
                });

                const remainingWeight = 100 - holdingSum;
                if (remainingWeight > 0.01) {
                    const portWeight = etfWeight * (remainingWeight / 100);
                    const name = "Other Underlying Assets (" + etf.ticker + ")";
                    holdingsMap[name] = {
                        etfWeights: { [etf.ticker]: remainingWeight },
                        portfolioWeights: { [etf.ticker]: portWeight },
                        totalPortfolioWeight: portWeight
                    };
                }
            } else {
                const name = "Other Underlying Assets (" + etf.ticker + ")";
                holdingsMap[name] = {
                    etfWeights: { [etf.ticker]: 100 },
                    portfolioWeights: { [etf.ticker]: etfWeight },
                    totalPortfolioWeight: etfWeight
                };
            }
        });

        // Filter for overlaps (assets held by > 1 ETF in the portfolio)
        const overlaps = [];
        let totalOverlapPct = 0;

        Object.entries(holdingsMap).forEach(([name, data]) => {
            const contributingEtfs = Object.keys(data.etfWeights);
            if (contributingEtfs.length > 1) {
                overlaps.push({
                    name,
                    ...data,
                    contributingEtfs
                });
                totalOverlapPct += data.totalPortfolioWeight;
            }
        });

        overlaps.sort((a, b) => b.totalPortfolioWeight - a.totalPortfolioWeight);

        return {
            overlaps,
            totalOverlapPct,
            allHoldings: holdingsMap
        };
    }

    function generateLocalHeuristicReport(universe, allocations, overlapData, corrMatrix) {
        const { overlaps, totalOverlapPct } = overlapData;
        const n = universe.length;

        // Determine verdict parameters
        let verdictClass = "highlight-ok";
        let verdictText = "High Diversification Benefit";
        let verdictBadgeBg = "rgba(16, 185, 129, 0.15)";
        let verdictBadgeColor = "#34d399";
        let verdictDesc = "The portfolio contains funds with little to no holdings overlap and spans multiple distinct asset classes, providing excellent risk reduction.";

        if (totalOverlapPct > 40) {
            verdictClass = "highlight-overlap";
            verdictText = "High Concentration Risk (Low Diversification)";
            verdictBadgeBg = "rgba(244, 63, 94, 0.15)";
            verdictBadgeColor = "#fb7185";
            verdictDesc = "More than 40% of your portfolio flows into identical underlying stocks. You may be paying duplicate management fees for similar exposure. Consider swapping index funds with overlapping books.";
        } else if (totalOverlapPct > 15) {
            verdictClass = "highlight-info";
            verdictText = "Moderate Diversification Balance";
            verdictBadgeBg = "rgba(0, 242, 254, 0.12)";
            verdictBadgeColor = "#00f2fe";
            verdictDesc = "There is minor overlap in core holdings, typical for portfolios combining general equity and sector-specific equity index funds. The portfolio is reasonably balanced.";
        }

        const maxSingleOverlap = overlaps.length > 0 ? overlaps[0] : null;
        const maxSinglePct = maxSingleOverlap ? maxSingleOverlap.totalPortfolioWeight.toFixed(2) : "0.00";
        const maxSingleName = maxSingleOverlap ? maxSingleOverlap.name : "None";

        let reportHtml = "";

        // Top Status Strip
        reportHtml += `
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:14px; padding-bottom:10px; border-bottom:1px solid rgba(255,255,255,0.06);">
                <div style="font-size: 11px; color: var(--accent); font-weight: 700; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="check-circle-2" style="width:13px; height:13px; color:#34d399;"></i> Quantitative Similarity &amp; Overlap Audit
                </div>
                <span style="font-size: 9.5px; font-weight: 700; padding: 2px 8px; border-radius: 10px; background: ${verdictBadgeBg}; color: ${verdictBadgeColor};">
                    ${verdictText}
                </span>
            </div>

            <!-- Summary KPI Cards -->
            <div class="similarity-kpi-grid">
                <div class="similarity-kpi-card">
                    <span class="similarity-kpi-label">Combined Overlap</span>
                    <span class="similarity-kpi-val ${totalOverlapPct > 40 ? 'highlight-overlap' : (totalOverlapPct > 15 ? 'highlight-info' : 'highlight-ok')}">
                        ${totalOverlapPct.toFixed(2)}%
                    </span>
                    <span class="similarity-kpi-sub">of total portfolio weight</span>
                </div>
                <div class="similarity-kpi-card">
                    <span class="similarity-kpi-label">Shared Constituents</span>
                    <span class="similarity-kpi-val">${overlaps.length}</span>
                    <span class="similarity-kpi-sub">held across &ge; 2 funds</span>
                </div>
                <div class="similarity-kpi-card">
                    <span class="similarity-kpi-label">Top Shared Asset</span>
                    <span class="similarity-kpi-val" style="font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${maxSingleName}">
                        ${maxSingleName}
                    </span>
                    <span class="similarity-kpi-sub">${maxSinglePct}% portfolio weight</span>
                </div>
                <div class="similarity-kpi-card">
                    <span class="similarity-kpi-label">Audited Universe</span>
                    <span class="similarity-kpi-val">${universe.length} ETFs</span>
                    <span class="similarity-kpi-sub">100% weights allocated</span>
                </div>
            </div>
        `;

        // Overlapping Constituents List
        reportHtml += `<h4>Underlying Stock Overlap &amp; Concentration Tilt</h4>`;
        if (overlaps.length > 0) {
            reportHtml += `
                <p>The following underlying companies are held simultaneously across multiple ETFs in your allocation, increasing concentration in single business models:</p>
                <div class="overlap-holdings-grid">
            `;

            overlaps.forEach(o => {
                const sourceTags = Object.entries(o.etfWeights).map(([ticker, w]) => 
                    `<span class="overlap-source-tag">${ticker} (${w.toFixed(1)}%)</span>`
                ).join("");

                const maxBar = Math.min(100, (o.totalPortfolioWeight / Math.max(1, totalOverlapPct)) * 100);

                reportHtml += `
                    <div class="overlap-holding-item">
                        <div class="overlap-holding-head">
                            <span class="overlap-holding-name">${o.name}</span>
                            <span class="overlap-holding-pct">${o.totalPortfolioWeight.toFixed(2)}%</span>
                        </div>
                        <div class="overlap-bar-bg">
                            <div class="overlap-bar-fill" style="width: ${maxBar}%;"></div>
                        </div>
                        <div class="overlap-holding-sources">
                            ${sourceTags}
                        </div>
                    </div>
                `;
            });

            reportHtml += `</div>`;
        } else {
            reportHtml += `<p class="highlight-ok" style="margin-bottom: 14px;"><i data-lucide="shield-check" style="width:13px; height:13px; display:inline-block; vertical-align:middle; margin-right:4px;"></i> Zero direct underlying stock overlap detected! The selected funds have completely disjoint stock books.</p>`;
        }

        // Return Correlation Matrix Analysis Section
        reportHtml += `<h4>Historical Return Correlation Linkages (Pearson Matrix)</h4>`;
        reportHtml += `<p>Based on historical daily returns, here is the correlation breakdown between your selected assets:</p><ul>`;
        
        let hasHighCorr = false;
        let hasNegCorr = false;
        
        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                const r = corrMatrix[i][j];
                const rText = r >= 0 ? `+${r.toFixed(2)}` : r.toFixed(2);
                let interpretation = "";
                
                if (r > 0.75) {
                    interpretation = `<span class="highlight-overlap">Highly correlated (r = ${rText})</span>. These assets move together, providing minimal diversification benefit.`;
                    hasHighCorr = true;
                } else if (r > 0.3) {
                    interpretation = `<span class="highlight-info">Moderately correlated (r = ${rText})</span>. They offer reasonable balance and typical stock market exposure.`;
                } else if (r < -0.05) {
                    interpretation = `<span class="highlight-ok">Negatively correlated (r = ${rText})</span>. These assets act as a hedge, providing strong risk-offsetting benefits when markets fluctuate.`;
                    hasNegCorr = true;
                } else {
                    interpretation = `<span>Uncorrelated (r = ${rText})</span>. They move independently, offering good diversification across distinct asset classes.`;
                }
                
                reportHtml += `<li><strong>${universe[i].ticker} &amp; ${universe[j].ticker}</strong>: ${interpretation}</li>`;
            }
        }
        reportHtml += `</ul>`;
        
        // Hierarchical Clustering (Dendrogram) Interpretation Section
        reportHtml += `<h4>Hierarchical Clustering &amp; Asset Linkages</h4>`;
        if (hasHighCorr && hasNegCorr) {
            reportHtml += `<p>The hierarchical clustering tree groups your portfolio into highly-linked branches (such as overlapping equity funds) and distinct, long-distance branches (such as fixed income or hedges). Focus on increasing allocations in the distinct branches to reduce overall covariance.</p>`;
        } else if (hasHighCorr) {
            reportHtml += `<p>The dendrogram displays a short linkage distance between most assets in your portfolio, suggesting they belong to the same core cluster. Consider adding structurally distinct assets (like gold or foreign bonds) to form separate, high-distance branches.</p>`;
        } else {
            reportHtml += `<p>The dendrogram exhibits long linkage branches, confirming that your portfolio spans distinct asset groupings that behave independently. This hierarchical separation is a sign of robust asset class diversification.</p>`;
        }

        reportHtml += `<h4>Fund Profile &amp; Fee Comparison</h4>`;
        reportHtml += `<p>Key strategic differences across the selected funds:</p><ul>`;

        universe.forEach(etf => {
            reportHtml += `
                <li>
                    <strong>${etf.ticker} (${etf.issuer})</strong>: Focuses on <span class="highlight-info">${etf.assetClass}</span> with a <span class="highlight-info">${etf.risk} Risk</span> profile and a TER fee of <strong>${etf.ter.toFixed(2)}%</strong>.
                </li>
            `;
        });
        reportHtml += `</ul>`;

        reportHtml += `
            <div class="ai-verdict-box" style="margin-top: 16px;">
                <span class="filter-label" style="font-size: 8px;">Executive Diversification Verdict</span>
                <h5 class="${verdictClass}" style="margin: 4px 0; font-size: 12px; font-weight: 800; text-transform: uppercase;">${verdictText}</h5>
                <p style="margin: 0; font-size: 11.5px; line-height: 1.5; color: var(--text-secondary);">${verdictDesc}</p>
            </div>
        `;

        return reportHtml;
    }

    async function generateGeminiLLMReport(universe, allocations, overlapData, corrMatrix, apiKey) {
        const { overlaps, totalOverlapPct } = overlapData;
        const n = universe.length;

        const selectedEtfsDetails = universe.map(etf => {
            const weight = allocations[etf.ticker];
            const holdingsStr = (etf.holdings || []).map(h => `${h.name} (${h.weight.toFixed(1)}%)`).join(", ");
            return `- ETF: ${etf.ticker} (${etf.name}) | Weight in Portfolio: ${weight}% | Asset Class: ${etf.assetClass} | Risk: ${etf.risk} | TER: ${etf.ter}% | Holdings: [${holdingsStr}]`;
        }).join("\n");

        const overlapsStr = overlaps.map(o => {
            const etfDetails = Object.entries(o.etfWeights).map(([t, w]) => `${t}: ${w.toFixed(1)}% weight`).join(", ");
            return `- Holding: ${o.name} | Total weighted portfolio exposure: ${o.totalPortfolioWeight.toFixed(2)}% | Held in ETFs: [${etfDetails}]`;
        }).join("\n");

        let correlationLines = [];
        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                const r = corrMatrix[i][j];
                correlationLines.push(`- Correlation coefficient (r) between monthly returns of ${universe[i].ticker} and ${universe[j].ticker}: ${r.toFixed(2)}`);
            }
        }
        const correlationStr = correlationLines.join("\n");

        const prompt = `You are a highly experienced quantitative portfolio analyst and advisor.
Analyze the following JSE ETF portfolio allocations, monthly return correlation matrix (Pearson coefficients), and underlying stock holdings to compile a comprehensive overlap and similarity audit:

ETFS IN PORTFOLIO:
${selectedEtfsDetails}

OVERLAPPING CONSTITUENTS (Stocks held by multiple selected ETFs):
Combined portfolio weight overlap: ${totalOverlapPct.toFixed(2)}%
${overlapsStr || "No overlapping stocks detected."}

HISTORICAL MONTHLY RETURN CORRELATION COEFFICIENTS (r):
${correlationStr || "Not enough assets to calculate cross-correlations."}

Generate a premium investment analysis report including:
1. **Holdings Overlap & Concentration Risk (Similarities)**: Point out which stocks are shared between the ETFs, evaluate the concentration risk, and explain whether the overlap is healthy.
2. **Historical Return Correlations (Pearson Matrix)**: Interpret the provided monthly return correlation coefficients (Pearson matrix). Explain which ETF pairs move together (high r > 0.70) offering low diversification, which are moderately/lowly correlated, and which (if any) move in opposite directions acting as hedges.
3. **Hierarchical Clustering Analysis (Dendrogram)**: Explain how these correlation pairings would form a hierarchical clustering tree (dendrogram). Group the ETFs into similar branches versus distinct branches (e.g. bonds vs equities), and explain how allocating across separate branches reduces overall portfolio risk.
4. **Structural Divergences (Differences)**: Contrast the investment philosophies, sectors, geography (SA vs global), asset classes, fees, and dividend schedules of the selected ETFs.
5. **Actionable Diversification Verdict**: Assess the overall diversification quality. Provide specific, realistic recommendations (e.g. adding fixed income, gold, or sector-specific funds) to improve efficiency.

FORMATTING RULES:
- Use clean, professional HTML.
- Write headings using <h4>, paragraphs in <p>, lists in <ul>/<li>.
- Emphasize important terms using <strong>.
- Highlight metrics, overlap alerts, or positive indicators using the following predefined CSS classes:
  - Class "highlight-overlap" for high overlap/risk warnings (renders red).
  - Class "highlight-ok" for positive diversification indicators (renders green).
  - Class "highlight-info" for general portfolio statistics (renders teal).
- Put your final recommendation inside a div with class "ai-verdict-box".
- DO NOT wrap the output in markdown block ticks like \`\`\`html or \`\`\`. Write raw HTML text only.
- Write with professional, objective, and executive tone.`;

        try {
            const response = await fetch(`https://generativelanguage.googleapis.com/v1/models/gemini-3.6-flash:generateContent?key=${apiKey}`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    contents: [{
                        parts: [{ text: prompt }]
                    }]
                })
            });

            if (!response.ok) {
                const errData = await response.json();
                throw new Error(errData.error?.message || `HTTP error ${response.status}`);
            }

            const data = await response.json();
            let resultText = data.candidates?.[0]?.content?.parts?.[0]?.text;
            if (!resultText) {
                throw new Error("Empty response received from Gemini LLM API.");
            }

            resultText = resultText.replace(/^\s*```html/i, "").replace(/^\s*```/i, "").replace(/```\s*$/i, "").trim();

            return resultText;
        } catch (err) {
            console.error("Gemini API call failed:", err);
            throw err;
        }
    }

    async function triggerAiHoldingsAnalysis(panelId = "portfolio") {
        const isCustom = panelId === "builder";
        const isSens = panelId === "sens";

        aiAnalysisRequestCount++;
        const currentRequestNum = aiAnalysisRequestCount;

        const wrapper = document.getElementById(`${panelId}-ai-analyst-wrapper`) || document.getElementById("sens-ai-analyst-wrapper") || document.getElementById("portfolio-ai-analyst-wrapper");
        if (!wrapper) return;
        const keyInput = document.getElementById(`${panelId}-gemini-key`) || document.getElementById("sens-gemini-key") || document.getElementById("portfolio-gemini-key");
        const resultBox = wrapper.querySelector(".ai-analyst-result-box");
        const placeholder = wrapper.querySelector(".ai-result-placeholder");
        const content = wrapper.querySelector(".ai-result-content");
        const loading = wrapper.querySelector(".ai-result-loading");
        const analyzeBtn = wrapper.querySelector(".ai-analyze-btn");
        const downloadBtn = wrapper.querySelector(".ai-download-btn");

        if (downloadBtn) {
            downloadBtn.classList.add("hide");
        }

        const apiKey = keyInput ? keyInput.value.trim() : "";
        if (apiKey) {
            localStorage.setItem("gemini_api_key", apiKey);
            ["portfolio", "builder", "sens", "registry", "sens-feed"].forEach(id => {
                const inp = document.getElementById(`${id}-gemini-key`);
                if (inp) inp.value = apiKey;
            });
        }

        let activeTickers = [];
        let allocations = {};

        if (isSens) {
            const selectEl = document.getElementById("sens-overlap-portfolio-select");
            const selectedVal = selectEl ? selectEl.value : "active";
            if (selectedVal === "active") {
                if (activePortfolioId === "custom") {
                    activeTickers = Object.keys(customAllocations || {});
                    allocations = customAllocations || {};
                } else {
                    const p = portfolios.find(p => p.id === activePortfolioId) || portfolios[0];
                    if (p) {
                        activeTickers = Object.keys(p.allocations || {});
                        allocations = p.allocations || {};
                    }
                }
            } else if (selectedVal === "custom") {
                activeTickers = Object.keys(customAllocations || {});
                allocations = customAllocations || {};
            } else if (selectedVal === "top_jse") {
                activeTickers = ["STX40", "NFEMOM", "STXCAP", "CSEW40", "SYG40"];
                allocations = { STX40: 20, NFEMOM: 20, STXCAP: 20, CSEW40: 20, SYG40: 20 };
            } else {
                const p = portfolios.find(p => p.id === selectedVal);
                if (p) {
                    activeTickers = Object.keys(p.allocations || {});
                    allocations = p.allocations || {};
                }
            }
        } else if (isCustom) {
            activeTickers = Object.keys(customAllocations);
            allocations = customAllocations;
        } else {
            const portfolio = portfolios.find(p => p.id === activePortfolioId) || portfolios[0];
            if (portfolio) {
                activeTickers = Object.keys(portfolio.allocations || {});
                allocations = portfolio.allocations || {};
            }
        }

        if (activeTickers.length < 2) {
            alert("AI diversification analysis requires at least 2 selected ETFs in the portfolio to compare similarities and overlaps.");
            return;
        }

        const universe = activeTickers.map(t => etfs.find(e => e.ticker === t)).filter(d => d !== undefined);
        if (universe.length < 2) return;

        analyzeBtn.disabled = true;
        analyzeBtn.innerHTML = `<span class="sankey-spinner" style="width:12px;height:12px;display:inline-block;vertical-align:middle;margin-right:4px;"></span> Analyzing...`;
        placeholder.classList.add("hide");
        content.classList.add("hide");
        loading.classList.remove("hide");

        // Calculate Pearson Monthly Return Correlation Matrix (r) dynamically
        const n = universe.length;
        const monthlyReturns = [];
        const meanReturns = [];
        const minLen = Math.max(21, Math.min(...universe.map(e => (e.history && e.history.length) ? e.history.length : 250)));
        universe.forEach((etf) => {
            const prices = etf.history.slice(-minLen);
            const returns = [];
            let sum = 0;
            // Calculate returns over 21-day intervals
            for (let i = prices.length - 1; i >= 21; i -= 21) {
                const r = (prices[i] - prices[i - 21]) / prices[i - 21];
                returns.unshift(r);
                sum += r;
            }
            monthlyReturns.push(returns);
            meanReturns.push(returns.length > 0 ? sum / returns.length : 0);
        });

        const covMatrix = [];
        const len = monthlyReturns[0].length;
        for (let i = 0; i < n; i++) {
            covMatrix[i] = [];
            for (let j = 0; j < n; j++) {
                let covSum = 0;
                const meanI = meanReturns[i];
                const meanJ = meanReturns[j];
                for (let t = 0; t < len; t++) {
                    covSum += (monthlyReturns[i][t] - meanI) * (monthlyReturns[j][t] - meanJ);
                }
                covMatrix[i][j] = len > 1 ? covSum / (len - 1) : 0;
            }
        }

        const stdDevs = [];
        const corrMatrix = [];
        for (let i = 0; i < n; i++) {
            stdDevs[i] = Math.sqrt(Math.max(0, covMatrix[i][i]));
        }

        for (let i = 0; i < n; i++) {
            corrMatrix[i] = [];
            for (let j = 0; j < n; j++) {
                if (i === j) {
                    corrMatrix[i][j] = 1.0;
                } else {
                    const den = stdDevs[i] * stdDevs[j];
                    corrMatrix[i][j] = den > 1e-12 ? Math.min(1.0, Math.max(-1.0, covMatrix[i][j] / den)) : 0.0;
                }
            }
        }

        try {
            const overlapData = calculateHoldingsOverlap(universe, allocations);

            let reportHtml = "";
            if (apiKey) {
                reportHtml = await generateGeminiLLMReport(universe, allocations, overlapData, corrMatrix, apiKey);
            } else {
                reportHtml = generateLocalHeuristicReport(universe, allocations, overlapData, corrMatrix);
            }

            if (!apiKey) {
                // Add a small 250ms smooth transition so local analysis has clear visual feedback
                await new Promise(r => setTimeout(r, 250));
            }

            if (currentRequestNum !== aiAnalysisRequestCount) {
                return;
            }

            content.innerHTML = reportHtml;
            loading.classList.add("hide");
            content.classList.remove("hide");
            content.style.animation = "fadeIn 0.3s ease";
            if (downloadBtn) {
                downloadBtn.classList.remove("hide");
            }
            lucide.createIcons();
        } catch (err) {
            if (currentRequestNum !== aiAnalysisRequestCount) {
                return;
            }
            console.error("AI Analysis failed:", err);
            content.innerHTML = `
                <div style="color: var(--danger); font-size: 11px; display: flex; align-items: center; gap: 8px;">
                    <i data-lucide="alert-octagon" style="width: 16px; height: 16px;"></i>
                    <span>AI Analysis Failed: ${err.message}. Please check your Gemini API key and internet connection, or clear the key to run the local analysis.</span>
                </div>
            `;
            loading.classList.add("hide");
            content.classList.remove("hide");
            if (downloadBtn) {
                downloadBtn.classList.add("hide");
            }
            lucide.createIcons();
        } finally {
            if (currentRequestNum === aiAnalysisRequestCount) {
                analyzeBtn.disabled = false;
                analyzeBtn.innerHTML = `<i data-lucide="cpu" style="width: 12px; height: 12px;"></i> Analyze Overlap`;
                if (window.lucide) lucide.createIcons();
            }
        }
    }

    function downloadAiReport(panelId = "portfolio") {
        const isCustom = panelId === "builder";
        const isSens = panelId === "sens";
        
        let pName = "";
        let allocations = {};

        if (isSens) {
            const selectEl = document.getElementById("sens-overlap-portfolio-select");
            const selectedVal = selectEl ? selectEl.value : "active";
            if (selectedVal === "active") {
                if (activePortfolioId === "custom") {
                    pName = "Custom Portfolio";
                    allocations = customAllocations || {};
                } else {
                    const p = portfolios.find(x => x.id === activePortfolioId) || portfolios[0];
                    pName = p ? p.name : "Active Portfolio";
                    allocations = p ? p.allocations : {};
                }
            } else if (selectedVal === "custom") {
                pName = "Custom Portfolio";
                allocations = customAllocations || {};
            } else if (selectedVal === "top_jse") {
                pName = "Top 5 Core JSE Equity ETFs";
                allocations = { STX40: 20, NFEMOM: 20, STXCAP: 20, CSEW40: 20, SYG40: 20 };
            } else {
                const p = portfolios.find(x => x.id === selectedVal);
                pName = p ? p.name : "Portfolio";
                allocations = p ? p.allocations : {};
            }
        } else if (isCustom) {
            pName = "Custom Portfolio";
            allocations = customAllocations;
        } else {
            const p = portfolios.find(x => x.id === activePortfolioId) || portfolios[0];
            pName = p ? p.name : "Portfolio";
            allocations = p ? p.allocations : {};
        }

        // Get the generated AI Report text from DOM
        const wrapper = document.getElementById(`${panelId}-ai-analyst-wrapper`) || document.getElementById("sens-ai-analyst-wrapper");
        const reportContent = wrapper ? wrapper.querySelector(".ai-result-content").innerHTML : "";

        // Get Pearson Correlation Heatmap HTML table from DOM
        const heatmapId = isCustom ? "builder-heatmap-container" : "portfolio-heatmap-container";
        const heatmapContainer = document.getElementById(heatmapId);
        const heatmapHtml = heatmapContainer ? heatmapContainer.innerHTML : "";

        // Get Dendrogram SVG from DOM
        const dendrogramId = isCustom ? "builder-dendrogram-container" : "portfolio-dendrogram-container";
        const dendrogramContainer = document.getElementById(dendrogramId);
        const dendrogramSvg = dendrogramContainer ? dendrogramContainer.innerHTML : "";

        // Get Sankey SVG from DOM
        const sankeyId = isCustom ? "builder-sankey-container" : "portfolio-sankey-container";
        const sankeyContainer = document.getElementById(sankeyId);
        const sankeySvg = sankeyContainer ? sankeyContainer.innerHTML : "";

        // Create tabular portfolio details at start
        let constituentsRows = "";
        let totalTer = 0;
        let totalYield = 0;
        let total1yRet = 0;
        
        Object.entries(allocations).forEach(([ticker, weight]) => {
            const etf = etfs.find(e => e.ticker === ticker);
            if (!etf) return;
            const allocWeightDecimal = weight / 100;
            totalTer += etf.ter * allocWeightDecimal;
            totalYield += etf.yield * allocWeightDecimal;
            const r250 = (etf.r250 !== null && etf.r250 !== undefined && !isNaN(etf.r250)) ? etf.r250 : 0;
            total1yRet += r250 * allocWeightDecimal;
            
            let ret1yText = "-";
            let retColor = "#64748b";
            if (etf.r250 !== null && etf.r250 !== undefined && !isNaN(etf.r250)) {
                retColor = etf.r250 >= 0 ? '#10b981' : '#ef4444';
                ret1yText = `${etf.r250 >= 0 ? '+' : ''}${etf.r250.toFixed(1)}%`;
            }

            constituentsRows += `
                <tr>
                    <td><span style="font-weight:bold; border:1px solid #cbd5e1; padding:2px 6px; border-radius:4px; font-size:10px; background:#f8fafc; color:#334155;">${etf.ticker}</span></td>
                    <td><strong>${etf.name}</strong></td>
                    <td>${etf.assetClass}</td>
                    <td style="color:#7c3aed; font-weight:bold;">${weight}%</td>
                    <td style="color:${retColor}; font-weight:bold;">${ret1yText}</td>
                </tr>
            `;
        });

        const dateStr = new Date().toLocaleDateString("en-ZA", { day: 'numeric', month: 'short', year: 'numeric' });

        const printWindow = window.open("", "_blank", "width=850,height=900");
        printWindow.document.write(`
            <!DOCTYPE html>
            <html>
            <head>
                <title>AI Holdings Overlap & Similarity Analyst Report</title>
                <link rel="preconnect" href="https://fonts.googleapis.com">
                <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
                <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800&display=swap" rel="stylesheet">
                <style>
                    body {
                        font-family: 'Outfit', sans-serif;
                        background: #fff;
                        color: #1e293b;
                        margin: 0;
                        padding: 40px;
                        line-height: 1.5;
                        font-size: 13px;
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                    }
                    
                    .report-header {
                        display: flex;
                        justify-content: space-between;
                        align-items: center;
                        border-bottom: 2px solid #7c3aed;
                        padding-bottom: 20px;
                        margin-bottom: 30px;
                    }
                    
                    .logo-text h1 {
                        font-size: 24px;
                        font-weight: 800;
                        margin: 0;
                        color: #0f172a;
                    }
                    
                    .logo-text h1 span {
                        color: #7c3aed;
                    }
                    
                    .logo-sub {
                        font-size: 10px;
                        color: #64748b;
                        text-transform: uppercase;
                        letter-spacing: 1px;
                        font-weight: 600;
                    }
                    
                    .report-meta {
                        text-align: right;
                        font-size: 11px;
                        color: #64748b;
                    }
                    
                    .report-title-section {
                        margin-bottom: 24px;
                    }
                    
                    .report-title-section h2 {
                        font-size: 20px;
                        font-weight: 800;
                        margin: 0 0 6px 0;
                        color: #0f172a;
                    }
                    
                    .report-tagline {
                        font-size: 12px;
                        color: #7c3aed;
                        font-weight: 700;
                        text-transform: uppercase;
                    }
                    
                    .section-card {
                        border: 1px solid #e2e8f0;
                        border-radius: 8px;
                        padding: 20px;
                        margin-bottom: 24px;
                        page-break-inside: avoid;
                        background: #f8fafc;
                    }
                    
                    .section-card-title {
                        font-size: 12px;
                        font-weight: 800;
                        text-transform: uppercase;
                        color: #0f172a;
                        border-bottom: 1px solid #e2e8f0;
                        padding-bottom: 8px;
                        margin-bottom: 14px;
                        letter-spacing: 0.5px;
                    }
                    
                    table {
                        width: 100%;
                        border-collapse: collapse;
                        font-size: 11px;
                        margin-bottom: 10px;
                    }
                    
                    th, td {
                        padding: 8px 12px;
                        text-align: left;
                        border-bottom: 1px solid #e2e8f0;
                    }
                    
                    th {
                        background: #f1f5f9;
                        color: #475569;
                        font-weight: 700;
                        text-transform: uppercase;
                    }
                    
                    td {
                        color: #334155;
                    }
                    
                    /* Pearson table styling */
                    .heatmap-table {
                        width: 100%;
                        border-collapse: collapse;
                        margin-top: 10px;
                    }
                    .heatmap-table th {
                        font-size: 9px;
                        color: #475569;
                        text-align: center;
                        padding: 4px;
                    }
                    .heatmap-table td {
                        text-align: center;
                        font-size: 10px;
                        font-weight: bold;
                        padding: 8px 4px;
                        border: 1px solid #e2e8f0;
                        color: #1e293b;
                    }
                    .heatmap-row-label {
                        font-size: 10px;
                        font-weight: bold;
                        color: #475569;
                        text-align: right !important;
                        padding-right: 8px !important;
                    }
                    
                    /* Dendrogram styling */
                    .dendrogram-svg {
                        display: block;
                        margin: 0 auto;
                        max-width: 350px;
                        height: auto;
                    }
                    .dendrogram-line {
                        fill: none;
                        stroke: #7c3aed;
                        stroke-width: 1.5px;
                    }
                    .dendrogram-label {
                        font-size: 9px;
                        font-weight: bold;
                        fill: #475569;
                        font-family: 'Outfit', sans-serif;
                    }
                    .dendrogram-node-circle {
                        fill: #7c3aed;
                    }
                    
                    .print-grid {
                        display: grid;
                        grid-template-columns: 1fr 1fr;
                        gap: 20px;
                    }
                    
                    .page-break {
                        page-break-before: always;
                    }

                    /* Sankey Flow Styles */
                    .sankey-svg {
                        display: block !important;
                        margin: 0 !important;
                        width: 100% !important;
                        min-width: 0 !important;
                        max-width: 100% !important;
                        height: auto !important;
                        max-height: 480px !important;
                        user-select: none;
                    }
                    .sankey-link {
                        fill: none;
                        opacity: 0.35 !important;
                    }
                    .sankey-node {
                        stroke-width: 1.5;
                    }
                    rect.sankey-node-left {
                        fill-opacity: 0.25 !important;
                    }
                    rect.sankey-node-right {
                        fill-opacity: 0.25 !important;
                    }
                    /* Ensure hidden/Other node is visible in print */
                    rect.sankey-node-right[style*="rgba(255, 255, 255,"] ,
                    rect.sankey-node-right[style*="rgba(255,255,255,"] {
                        fill: #f1f5f9 !important;
                        stroke: #cbd5e1 !important;
                        fill-opacity: 1 !important;
                    }
                    .sankey-label {
                        font-family: 'Outfit', sans-serif;
                        fill: #0f172a !important;
                        font-size: 12px;
                        font-weight: 700;
                    }
                    .sankey-label-left {
                        text-anchor: end;
                    }
                    .sankey-label-right {
                        text-anchor: start;
                        font-size: 11px;
                        font-weight: 600;
                    }
                    .sankey-value-sub {
                        fill: #475569 !important;
                        font-weight: 500;
                    }
                    .sankey-value-sub.sankey-label-left {
                        font-size: 10px;
                    }
                    .sankey-value-sub.sankey-label-right {
                        font-size: 9px;
                    }
                    .analytics-interpretation-guide {
                        margin-top: 14px;
                        padding: 12px 14px;
                        background: #f8fafc;
                        border-left: 3px solid #3b82f6;
                        border-radius: 4px;
                        font-size: 11px;
                        line-height: 1.5;
                        color: #475569;
                    }
                    
                    .footer-disclaimer {
                        font-size: 9px;
                        color: #94a3b8;
                        border-top: 1px solid #e2e8f0;
                        padding-top: 15px;
                        margin-top: 30px;
                        text-align: center;
                    }

                    /* AI Result HTML styles in report */
                    .ai-verdict-box {
                        border-radius: 6px;
                        padding: 12px 16px;
                        font-size: 11px;
                        margin-top: 14px;
                        border: 1px solid #e2e8f0;
                        background: #f8fafc;
                        color: #334155;
                    }
                    .ai-verdict-box h5 {
                        margin: 0 0 6px 0;
                        font-size: 12px;
                        font-weight: 800;
                        text-transform: uppercase;
                    }
                    /* Legible high-contrast highlight colors for white print background */
                    .highlight-overlap {
                        color: #b91c1c !important; /* Rich deep red */
                        font-weight: bold;
                    }
                    .highlight-ok {
                        color: #166534 !important; /* Rich deep green */
                        font-weight: bold;
                    }
                    .highlight-info {
                        color: #0369a1 !important; /* Rich deep blue */
                        font-weight: bold;
                    }

                    /* Dynamic high-contrast verdict box colors based on content */
                    .ai-verdict-box:has(.highlight-overlap) {
                        background: #fef2f2 !important;
                        border-color: #fecaca !important;
                        color: #7f1d1d !important;
                    }
                    .ai-verdict-box:has(.highlight-ok) {
                        background: #f0fdf4 !important;
                        border-color: #bbf7d0 !important;
                        color: #14532d !important;
                    }
                    .ai-verdict-box:has(.highlight-info) {
                        background: #f0f9ff !important;
                        border-color: #bae6fd !important;
                        color: #0c4a6e !important;
                    }
                    /* Specific overrides inside verdict box to ensure contrast */
                    .ai-verdict-box .highlight-overlap {
                        color: #991b1b !important;
                    }
                    .ai-verdict-box .highlight-ok {
                        color: #15803d !important;
                    }
                    .ai-verdict-box .highlight-info {
                        color: #0369a1 !important;
                    }
                </style>
            </head>
            <body>
                <!-- --- HEADER --- -->
                <header class="report-header">
                    <div class="logo-text">
                        <h1>JSE ETF <span>Analyzer</span></h1>
                        <span class="logo-sub">AI Holdings Overlap & Similarity Analyst Suite</span>
                    </div>
                    <div class="report-meta">
                        <div>Generated: <strong>${dateStr}</strong></div>
                        <div>Report Type: <strong>Diversification Audit</strong></div>
                        <div>Base Currency: <strong>ZAR (R)</strong></div>
                    </div>
                </header>
                
                <!-- --- TITLE --- -->
                <div class="report-title-section">
                    <h2>${pName} - Diagnostic Audit</h2>
                    <div class="report-tagline">Diversification, Overlap & Clustering Analysis</div>
                </div>
                
                <!-- --- PORTFOLIO SUMMARY --- -->
                <div class="section-card">
                    <div class="section-card-title">1. Portfolio Constituents & Summary Metrics</div>
                    <div style="display:flex; justify-content:space-between; margin-bottom:15px; font-size:11px; color:#475569;">
                        <div>Aggregated TER: <strong>${totalTer.toFixed(2)}%</strong></div>
                        <div>Aggregated Dividend Yield: <strong>${totalYield.toFixed(2)}%</strong></div>
                        <div>1-Year Return: <strong style="color:${total1yRet >= 0 ? '#10b981' : '#ef4444'}">${total1yRet >= 0 ? '+' : ''}${total1yRet.toFixed(1)}%</strong></div>
                    </div>
                    <table>
                        <thead>
                            <tr>
                                <th>Ticker</th>
                                <th>Fund Name</th>
                                <th>Asset Class</th>
                                <th>Weight</th>
                                <th>1Y Return</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${constituentsRows}
                        </tbody>
                    </table>
                </div>

                <div class="page-break"></div>

                <!-- --- HEADER PAGE 2 --- -->
                <header class="report-header">
                    <div class="logo-text">
                        <h1>JSE ETF <span>Analyzer</span></h1>
                        <span class="logo-sub">AI Holdings Overlap & Similarity Analyst Suite</span>
                    </div>
                    <div class="report-meta">
                        <div>Portfolio: <strong>${pName}</strong></div>
                    </div>
                </header>

                <!-- --- CORRELATION DIAGRAMS --- -->
                <div class="print-grid">
                    <div class="section-card" style="padding:15px; margin-bottom:0;">
                        <div class="section-card-title">2. Pearson Correlation Heatmap</div>
                        <div style="margin: 10px 0;">
                            ${heatmapHtml}
                        </div>
                    </div>

                    <div class="section-card" style="padding:15px; margin-bottom:0;">
                        <div class="section-card-title">3. Hierarchical Clustering Dendrogram</div>
                        <div style="text-align:center; margin: 15px 0;">
                            ${dendrogramSvg}
                        </div>
                    </div>
                </div>
                
                <div class="page-break"></div>

                <!-- --- HEADER PAGE 3 --- -->
                <header class="report-header">
                    <div class="logo-text">
                        <h1>JSE ETF <span>Analyzer</span></h1>
                        <span class="logo-sub">AI Holdings Overlap & Similarity Analyst Suite</span>
                    </div>
                    <div class="report-meta">
                        <div>Portfolio: <strong>${pName}</strong></div>
                    </div>
                </header>

                <!-- --- SANKEY FLOW DIAGRAM --- -->
                <div class="section-card">
                    <div class="section-card-title">4. Underlying Asset Holdings Flow (Sankey Diversification)</div>
                    <div class="sankey-print-container" style="text-align:left; margin: 15px 0; overflow: visible;">
                        ${sankeySvg}
                    </div>
                    <div class="analytics-interpretation-guide" style="margin-top: 14px; padding: 12px 14px; background: #f8fafc; border-left: 3px solid #3b82f6; border-radius: 4px; font-size: 11px; line-height: 1.5; color: #475569;">
                        <div style="font-weight: 700; color: #0f172a; margin-bottom: 6px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.3px; display: flex; align-items: center; gap: 6px;">
                            Understanding the Holdings Flow (Sankey Diagram)
                        </div>
                        This diagram maps the flow of capital from the portfolio level down to the top underlying stock holdings:
                        <ul style="margin: 6px 0 0 16px; padding: 0; display: flex; flex-direction: column; gap: 4px;">
                            <li><strong>Left to Middle (Portfolio to ETFs):</strong> The width of each path represents your target allocation weight for that ETF. A thicker flow indicates a larger capital allocation.</li>
                            <li><strong>Middle to Right (ETFs to Stocks):</strong> Shows the weighted exposure to the ETF's top underlying stock holdings. The flow thickness corresponds to the stock's weight inside the ETF multiplied by the ETF's portfolio allocation.</li>
                            <li><strong>Flow Convergence (Overlap Analysis):</strong> When multiple ETFs hold shares in the same underlying company (e.g., Naspers, FirstRand), their flows merge into a single stock node on the right. This visualizes overlap and helps you identify hidden concentration risks across your portfolio.</li>
                        </ul>
                    </div>
                </div>

                <div class="page-break"></div>

                <!-- --- HEADER PAGE 4 --- -->
                <header class="report-header">
                    <div class="logo-text">
                        <h1>JSE ETF <span>Analyzer</span></h1>
                        <span class="logo-sub">AI Holdings Overlap & Similarity Analyst Suite</span>
                    </div>
                    <div class="report-meta">
                        <div>Portfolio: <strong>${pName}</strong></div>
                    </div>
                </header>

                <!-- --- AI DIAGNOSTICS --- -->
                <div class="section-card">
                    <div class="section-card-title">5. AI Analyst Overlap & Similarity Study</div>
                    <div class="ai-narrative">
                        ${reportContent}
                    </div>
                </div>
                
                <div class="footer-disclaimer">
                    <strong>Disclaimer:</strong> Financial analytics tools are provided for demonstration purposes only. Historical ETF correlations and holding overlap ratios do not guarantee future returns. Always read the Minimum Disclosure Document (MDD) before investing.
                </div>
            </body>
            </html>
        `);
        
        printWindow.document.close();
        printWindow.focus();
        
        setTimeout(() => {
            printWindow.print();
        }, 800);
    }


// ─── Global Bindings ───
    function initCurrencyToggle() {
        const zarBtn = document.getElementById("btn-currency-zar");
        const usdBtn = document.getElementById("btn-currency-usd");
        const headerCurrencyVal = document.getElementById("header-base-currency");
        if (!zarBtn || !usdBtn) return;

        const updateStyles = () => {
            if (state.currencyMode === "USD") {
                zarBtn.style.background = "transparent";
                zarBtn.style.color = "var(--text-muted)";
                zarBtn.classList.remove("active");

                usdBtn.style.background = "var(--accent)";
                usdBtn.style.color = "#000";
                usdBtn.classList.add("active");

                if (headerCurrencyVal) headerCurrencyVal.textContent = "USD ($)";
            } else {
                usdBtn.style.background = "transparent";
                usdBtn.style.color = "var(--text-muted)";
                usdBtn.classList.remove("active");

                zarBtn.style.background = "var(--accent)";
                zarBtn.style.color = "#000";
                zarBtn.classList.add("active");

                if (headerCurrencyVal) headerCurrencyVal.textContent = "ZAR (R)";
            }
        };

        const handleCurrencySwitch = (mode) => {
            if (state.currencyMode === mode) return;
            state.currencyMode = mode;
            updateStyles();
            renderEtfCards();
            if (activeDetailTicker) showEtfDetails(activeDetailTicker);
            if (window.drawComparisonChart) window.drawComparisonChart();
            if (window.initTickerTape) window.initTickerTape();
            if (typeof window.renderUsdZar12mChart === "function") window.renderUsdZar12mChart();
            if (typeof window.renderCurrenciesMarketIntelligence === "function") window.renderCurrenciesMarketIntelligence();
            const mZar = document.getElementById("btn-macro-curr-zar");
            const mUsd = document.getElementById("btn-macro-curr-usd");
            if (mZar && mUsd) {
                if (mode === "USD") {
                    mUsd.style.background = "var(--accent)";
                    mUsd.style.color = "#000";
                    mUsd.classList.add("active");
                    mZar.style.background = "transparent";
                    mZar.style.color = "var(--text-muted)";
                    mZar.classList.remove("active");
                } else {
                    mZar.style.background = "var(--accent)";
                    mZar.style.color = "#000";
                    mZar.classList.add("active");
                    mUsd.style.background = "transparent";
                    mUsd.style.color = "var(--text-muted)";
                    mUsd.classList.remove("active");
                }
            }
        };

        zarBtn.addEventListener("click", () => handleCurrencySwitch("ZAR"));
        usdBtn.addEventListener("click", () => handleCurrencySwitch("USD"));

        const headerBubble = (headerCurrencyVal && typeof headerCurrencyVal.closest === "function") ? headerCurrencyVal.closest(".stat-bubble") : null;
        if (headerBubble) {
            headerBubble.style.cursor = "pointer";
            headerBubble.title = "Click to toggle base currency between ZAR (R) and USD ($)";
            headerBubble.addEventListener("click", () => {
                const nextMode = state.currencyMode === "USD" ? "ZAR" : "USD";
                handleCurrencySwitch(nextMode);
            });
        }

        updateStyles();
    }

    function initTerToggle() {
        const netBtn = document.getElementById("btn-ter-net");
        const grossBtn = document.getElementById("btn-ter-gross");
        if (!netBtn || !grossBtn) return;

        const updateTerStyles = () => {
            if (state.terMode === "GROSS") {
                grossBtn.style.background = "#a855f7";
                grossBtn.style.color = "#fff";
                grossBtn.classList.add("active");

                netBtn.style.background = "transparent";
                netBtn.style.color = "var(--text-muted)";
                netBtn.classList.remove("active");
            } else {
                netBtn.style.background = "#a855f7";
                netBtn.style.color = "#fff";
                netBtn.classList.add("active");

                grossBtn.style.background = "transparent";
                grossBtn.style.color = "var(--text-muted)";
                grossBtn.classList.remove("active");
            }
        };

        const handleTerSwitch = (mode) => {
            if (state.terMode === mode) return;
            state.terMode = mode;
            updateTerStyles();
            renderEtfCards();
            if (activeDetailTicker) showEtfDetails(activeDetailTicker);
            if (window.drawComparisonChart) window.drawComparisonChart();
        };

        netBtn.addEventListener("click", () => handleTerSwitch("NET"));
        grossBtn.addEventListener("click", () => handleTerSwitch("GROSS"));

        updateTerStyles();
    }

    function initSensOverlapReport() {
        const sensAiBtn = document.getElementById("sens-ai-btn");
        const sensDownloadBtn = document.getElementById("sens-ai-download-btn");
        const sensKeyInput = document.getElementById("sens-gemini-key");
        const sensPortfolioSelect = document.getElementById("sens-overlap-portfolio-select");

        if (sensKeyInput) {
            const savedKey = localStorage.getItem("gemini_api_key");
            if (savedKey) sensKeyInput.value = savedKey;
            if (!sensKeyInput.dataset.bound) {
                sensKeyInput.dataset.bound = "true";
                sensKeyInput.addEventListener("input", (e) => {
                    const val = e.target.value.trim();
                    localStorage.setItem("gemini_api_key", val);
                    ["portfolio", "builder", "sens-feed", "registry"].forEach(id => {
                        const inp = document.getElementById(`${id}-gemini-key`);
                        if (inp && inp !== sensKeyInput) inp.value = val;
                    });
                });
            }
        }

        if (sensAiBtn && !sensAiBtn.dataset.bound) {
            sensAiBtn.dataset.bound = "true";
            sensAiBtn.addEventListener("click", () => triggerAiHoldingsAnalysis("sens"));
        }

        if (sensDownloadBtn && !sensDownloadBtn.dataset.bound) {
            sensDownloadBtn.dataset.bound = "true";
            sensDownloadBtn.addEventListener("click", () => downloadAiReport("sens"));
        }

        if (sensPortfolioSelect && !sensPortfolioSelect.dataset.bound) {
            sensPortfolioSelect.dataset.bound = "true";
            sensPortfolioSelect.addEventListener("change", () => {
                triggerAiHoldingsAnalysis("sens");
            });
        }
    }

    if (typeof window !== "undefined") {
        window.initCurrencyToggle = initCurrencyToggle;
        window.initTerToggle = initTerToggle;
        window.initSensOverlapReport = initSensOverlapReport;
        window.initExplorerViewSwitcher = initExplorerViewSwitcher;
        if (document.readyState === "loading") {
            document.addEventListener("DOMContentLoaded", () => {
                setTimeout(initCurrencyToggle, 100);
                setTimeout(initTerToggle, 100);
                setTimeout(initSensOverlapReport, 100);
                setTimeout(initExplorerViewSwitcher, 100);
            });
        } else {
            setTimeout(initCurrencyToggle, 100);
            setTimeout(initTerToggle, 100);
            setTimeout(initSensOverlapReport, 100);
            setTimeout(initExplorerViewSwitcher, 100);
        }
    }

window.populateIssuerDropdowns = populateIssuerDropdowns;
window.renderEtfCards = renderEtfCards;
window.renderEtfRegistry = renderEtfCards;
window.renderMonthlyReturnsMatrix = renderMonthlyReturnsMatrix;
window.loadLocalHistoricalHoldings = loadLocalHistoricalHoldings;
window.cleanHoldingName = cleanHoldingName;
window.getFactsheetUrlForTicker = getFactsheetUrlForTicker;
window.showEtfDetails = showEtfDetails;
window.getActiveDetailTicker = () => activeDetailTicker;
window.generateLocalHeuristicEtfReport = generateLocalHeuristicEtfReport;
window.generateGeminiEtfHoldingsReport = generateGeminiEtfHoldingsReport;
window.setupRegistryAiAnalyst = setupRegistryAiAnalyst;
window.generateISOTradingDates = generateISOTradingDates;
window.getFilteredSortedEtfs = getFilteredSortedEtfs;
window.downloadHistoricalData = downloadHistoricalData;
window.downloadPerformanceMatrix = downloadPerformanceMatrix;
window.fetchIssuerRatingsFromGemini = fetchIssuerRatingsFromGemini;
window.generateLocalHeuristicIssuerRatings = generateLocalHeuristicIssuerRatings;
window.updateIssuerAiRatingPanel = updateIssuerAiRatingPanel;
window.calculateHoldingsOverlap = calculateHoldingsOverlap;
window.generateLocalHeuristicReport = generateLocalHeuristicReport;
window.generateGeminiLLMReport = generateGeminiLLMReport;
window.triggerAiHoldingsAnalysis = triggerAiHoldingsAnalysis;
window.downloadAiReport = downloadAiReport;
window.initSensOverlapReport = initSensOverlapReport;
window.initCurrencyToggle = initCurrencyToggle;

export {
  populateIssuerDropdowns,
  renderEtfCards,
  renderMonthlyReturnsMatrix,
  loadLocalHistoricalHoldings,
  cleanHoldingName,
  getFactsheetUrlForTicker,
  showEtfDetails,
  generateLocalHeuristicEtfReport,
  generateGeminiEtfHoldingsReport,
  setupRegistryAiAnalyst,
  generateISOTradingDates,
  getFilteredSortedEtfs,
  downloadHistoricalData,
  downloadPerformanceMatrix,
  fetchIssuerRatingsFromGemini,
  generateLocalHeuristicIssuerRatings,
  updateIssuerAiRatingPanel,
  calculateHoldingsOverlap,
  generateLocalHeuristicReport,
  generateGeminiLLMReport,
  triggerAiHoldingsAnalysis,
  downloadAiReport,
  initSensOverlapReport,
  initRegistryEventListeners
};
