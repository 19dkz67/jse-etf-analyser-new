/**
 * js/modules/currencyReport.js
 * JSE ETF Intelligence Platform — ETF Intelligence & Currency Sensitivity Score Report
 *
 * Provides an institutional report under Currencies & Indexes that ranks all JSE ETFs
 * by their Universal ETF Quality Score (0–100), accompanied by their currency exposure profile,
 * FX sensitivity (ZAR Domestic vs USD/EUR/Global Offshore Hard Currency), fee drag, and returns.
 */

import { calculateEtfQualityScore, setIntelligenceWeightPreset, WEIGHTING_PRESETS } from "./etfQualityScore.js";
import { state } from "../core/state.js";
import { renderCurrenciesMarketIntelligence } from "./marketIntelligence.js";

let reportState = {
    searchQuery: "",
    selectedCurrency: "all", // "all" | "zar" | "usd" | "eur" | "commodity"
    selectedTier: "all",     // "all" | "ELITE" | "STRONG" | "MODERATE" | "CAUTION"
    sortKey: "score",        // "score" | "ticker" | "return" | "ter" | "yield"
    sortAsc: false,
    activePreset: "balanced",
    currentPage: 1,
    pageSize: 25
};

/**
 * Derives the currency exposure classification and sensitivity for any ETF
 */
export function getEtfCurrencyProfile(etf) {
    const ticker = (etf.ticker || "").toUpperCase();
    const assetClass = etf.assetClass || "";
    const name = etf.name || "";

    let currency = "ZAR";
    let currencyLabel = "ZAR Domestic";
    let currencyBadge = "🇿🇦 ZAR";
    let currencyCategory = "zar";
    let fxSensitivity = "Domestic ZAR Neutral";
    let fxBadgeClass = "badge-sa";

    if (assetClass === "Commodities" || ticker.includes("GLD") || ticker.includes("GOLD") || ticker.includes("SLV") || ticker.includes("PLD") || ticker.includes("RHO")) {
        currency = "USD_COMMODITY";
        currencyLabel = "Bullion / Commodity Hedge";
        currencyBadge = "🪙 Bullion";
        currencyCategory = "commodity";
        fxSensitivity = "Hard Asset & FX Hedge";
        fxBadgeClass = "badge-commodities";
    } else if (ticker.includes("US") || ticker.includes("500") || ticker.includes("NDQ") || ticker.includes("TECH") || ticker.includes("WDM") || ticker.includes("WORLD") || ticker.includes("GLOBAL") || assetClass === "Global Equity") {
        if (name.includes("Europe") || name.includes("Euro") || ticker.includes("EUR") || ticker.includes("CSEU")) {
            currency = "EUR";
            currencyLabel = "EUR / European Offshore";
            currencyBadge = "🇪🇺 EUR";
            currencyCategory = "eur";
            fxSensitivity = "Rand Weakness Beneficiary (EUR)";
            fxBadgeClass = "badge-global";
        } else if (name.includes("UK") || ticker.includes("GBP")) {
            currency = "GBP";
            currencyLabel = "GBP / UK Offshore";
            currencyBadge = "🇬🇧 GBP";
            currencyCategory = "eur";
            fxSensitivity = "Rand Weakness Beneficiary (GBP)";
            fxBadgeClass = "badge-global";
        } else {
            currency = "USD";
            currencyLabel = "USD Hard Currency";
            currencyBadge = "🇺🇸 USD";
            currencyCategory = "usd";
            fxSensitivity = "Rand Weakness Beneficiary (USD)";
            fxBadgeClass = "badge-global";
        }
    } else if (assetClass === "Fixed Income") {
        if (name.includes("Global") || ticker.includes("GLOBAL") || ticker.includes("WGBI") || ticker.includes("US")) {
            currency = "USD_BOND";
            currencyLabel = "Global Bond (Hard Currency)";
            currencyBadge = "🌐 Global Debt";
            currencyCategory = "usd";
            fxSensitivity = "Global Yields & FX Hedge";
            fxBadgeClass = "badge-bonds";
        } else {
            currency = "ZAR";
            currencyLabel = "ZAR Domestic Debt";
            currencyBadge = "🇿🇦 ZAR";
            currencyCategory = "zar";
            fxSensitivity = "SA Rates & SARB Monetary Policy";
            fxBadgeClass = "badge-bonds";
        }
    } else if (assetClass === "Real Estate") {
        if (name.includes("Global") || ticker.includes("GLPROP") || ticker.includes("WPROP")) {
            currency = "USD_RE";
            currencyLabel = "Global Property (USD/EUR)";
            currencyBadge = "🌐 Global RE";
            currencyCategory = "usd";
            fxSensitivity = "Rand Weakness Beneficiary";
            fxBadgeClass = "badge-property";
        } else {
            currency = "ZAR";
            currencyLabel = "SA Property (ZAR)";
            currencyBadge = "🇿🇦 ZAR";
            currencyCategory = "zar";
            fxSensitivity = "Domestic Prime Rates & Economy";
            fxBadgeClass = "badge-property";
        }
    }

    return { currency, currencyLabel, currencyBadge, currencyCategory, fxSensitivity, fxBadgeClass };
}

/**
 * Builds the complete scored universe with attached currency profiles
 */
export function getScoredEtfUniverse() {
    const rawEtfs = (typeof window !== "undefined" && window.etfs && window.etfs.length > 0)
        ? window.etfs
        : (state?.etfs || (typeof window !== "undefined" && window.JSE_DATA?.etfs) || []);

    return rawEtfs.map(etf => {
        const scoreData = calculateEtfQualityScore(etf);
        const currencyProfile = getEtfCurrencyProfile(etf);
        const r250 = (etf.r250 !== null && etf.r250 !== undefined && !isNaN(etf.r250)) ? parseFloat(etf.r250) : null;
        const ter = (etf.ter !== null && etf.ter !== undefined && !isNaN(etf.ter)) ? parseFloat(etf.ter) : 0;
        const divYield = (etf.yield !== null && etf.yield !== undefined && !isNaN(etf.yield)) ? parseFloat(etf.yield) : 0;

        return {
            etf,
            ticker: etf.ticker,
            name: (etf.name || '').replace(/\s*\(\s*\)$/, '').trim(),
            issuer: etf.issuer,
            assetClass: etf.assetClass,
            risk: etf.risk,
            price: etf.price || etf.latestPrice || 100,
            ter,
            yield: divYield,
            r250,
            r30: etf.r30 ?? null,
            score: scoreData.total,
            scoreExact: scoreData.totalExact ?? scoreData.total,
            rating: scoreData.rating,
            grade: scoreData.grade,
            classification: scoreData.classification,
            riskScore: scoreData.riskScore,
            riskLevel: scoreData.riskLevel,
            evidenceCoveragePct: scoreData.evidenceCoveragePct,
            dataTimestamp: scoreData.dataTimestamp,
            ratingColor: scoreData.ratingColor,
            ratingBadge: scoreData.ratingBadge,
            pillars: scoreData.pillars,
            currencyProfile
        };
    });
}

/**
 * Renders the ETF Intelligence & Currency Score Report into the Currencies panel
 */
export function renderCurrencyScoreReport() {
    let container = document.getElementById("currency-score-report-container");
    if (container && container.closest("#currencies-indexes-panel")) {
        container.remove();
        container = null;
    }
    if (!container) {
        const panel = document.getElementById("screener-panel");
        if (!panel) return;
        container = document.createElement("div");
        container.id = "currency-score-report-container";
        panel.appendChild(container);
    }

    const allScored = getScoredEtfUniverse();
    if (allScored.length === 0) {
        container.innerHTML = `
            <div class="glass-box" style="padding: 24px; text-align: center; color: var(--text-muted);">
                <i data-lucide="loader" class="spin" style="width: 24px; height: 24px; margin-bottom: 8px;"></i>
                <p style="margin: 0; font-size: 13px;">Loading ETF universe and compiling intelligence scores...</p>
            </div>
        `;
        if (window.lucide) window.lucide.createIcons();
        return;
    }

    // ── 1. Calculate Aggregate KPIs ──────────────────────────
    const totalCount = allScored.length;
    const avgScore = Math.round(allScored.reduce((sum, item) => sum + item.score, 0) / totalCount);
    const zarCount = allScored.filter(item => item.currencyProfile.currencyCategory === "zar").length;
    const offshoreCount = totalCount - zarCount;
    const zarPct = Math.round((zarCount / totalCount) * 100);
    const offshorePct = 100 - zarPct;

    const sortedByScore = [...allScored].sort((a, b) => b.score - a.score);
    const topEtf = sortedByScore[0];

    // ── 2. Filter & Sort Logic ──────────────────────────────
    let filtered = allScored.filter(item => {
        // Text Search
        if (reportState.searchQuery) {
            const q = reportState.searchQuery.toLowerCase();
            const matchesText = (item.ticker && item.ticker.toLowerCase().includes(q)) ||
                                (item.name && item.name.toLowerCase().includes(q)) ||
                                (item.issuer && item.issuer.toLowerCase().includes(q));
            if (!matchesText) return false;
        }

        // Currency Category
        if (reportState.selectedCurrency !== "all") {
            if (reportState.selectedCurrency === "eur") {
                const isEurOrGlobal = item.currencyProfile.currencyCategory === "eur" ||
                                      (item.currencyProfile.currencyBadge && item.currencyProfile.currencyBadge.includes("Global")) ||
                                      (item.currencyProfile.currencyLabel && item.currencyProfile.currencyLabel.toLowerCase().includes("global"));
                if (!isEurOrGlobal) return false;
            } else if (reportState.selectedCurrency === "usd") {
                const isPureUsd = item.currencyProfile.currencyCategory === "usd" &&
                                  !(item.currencyProfile.currencyBadge && item.currencyProfile.currencyBadge.includes("Global"));
                if (!isPureUsd) return false;
            } else {
                if (item.currencyProfile.currencyCategory !== reportState.selectedCurrency) return false;
            }
        }

        // Quality Tier: 100% strictly aligned with score ranges & ratings
        if (reportState.selectedTier !== "all") {
            const tier = reportState.selectedTier.toUpperCase();
            if (tier === "ELITE" && (item.score < 85 || item.rating.toUpperCase() !== "ELITE")) return false;
            if (tier === "STRONG" && (item.score < 70 || item.score >= 85 || item.rating.toUpperCase() !== "STRONG")) return false;
            if (tier === "MODERATE" && (item.score < 55 || item.score >= 70 || item.rating.toUpperCase() !== "MODERATE")) return false;
            if (tier === "CAUTION" && (item.score >= 55 || item.rating.toUpperCase() !== "CAUTION")) return false;
        }

        // Strategy Focus Filter: Actively filters funds matching the selected investment objective
        if (reportState.activePreset && reportState.activePreset !== "balanced") {
            if (reportState.activePreset === "growth") {
                // Growth & Momentum: Focus on Equities/Commodities with positive trailing momentum (r250 >= 8%)
                const ret = item.r250 !== null ? item.r250 : 0;
                const isGrowthAsset = item.assetClass !== "Fixed Income" && ret >= 8.0;
                if (!isGrowthAsset) return false;
            } else if (reportState.activePreset === "income") {
                // Income & Yield: Focus on funds delivering tangible distribution yield (yield >= 2.5%)
                const yld = item.yield || 0;
                if (yld < 2.5) return false;
            } else if (reportState.activePreset === "low_cost") {
                // Fee-Conscious: Focus on ultra-low cost core funds (TER <= 0.35%)
                const ter = item.ter || 0;
                if (ter > 0.35) return false;
            } else if (reportState.activePreset === "defensive") {
                // Defensive Capital Preservation: Focus on Fixed Income, Cash, or Low-Volatility / Bullion
                const isDefensiveClass = item.assetClass === "Fixed Income" ||
                                         item.assetClass === "Commodities" ||
                                         (item.r250 !== null && item.r250 >= 0 && (item.volatility || 14) <= 15);
                if (!isDefensiveClass) return false;
            }
        }

        return true;
    });

    // Apply Sorting
    filtered.sort((a, b) => {
        let valA, valB;
        if (reportState.sortKey === "ticker") {
            valA = a.ticker;
            valB = b.ticker;
            return reportState.sortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
        } else if (reportState.sortKey === "return") {
            valA = a.r250 ?? -999;
            valB = b.r250 ?? -999;
        } else if (reportState.sortKey === "ter") {
            valA = a.ter;
            valB = b.ter;
        } else if (reportState.sortKey === "yield") {
            valA = a.yield;
            valB = b.yield;
        } else {
            // Default "score"
            valA = a.score;
            valB = b.score;
        }

        return reportState.sortAsc ? (valA - valB) : (valB - valA);
    });

    // Pagination
    const totalPages = Math.ceil(filtered.length / reportState.pageSize) || 1;
    if (reportState.currentPage > totalPages) reportState.currentPage = totalPages;
    const startIndex = (reportState.currentPage - 1) * reportState.pageSize;
    const pageItems = filtered.slice(startIndex, startIndex + reportState.pageSize);

    // ── 3. Render HTML ───────────────────────────────────────
    container.innerHTML = `
        <div class="glass-box currency-score-report-card" style="padding: 22px; border-radius: var(--radius-lg, 16px); display: flex; flex-direction: column; gap: 18px; border: 1px solid rgba(212, 168, 75, 0.2); background: rgba(10, 16, 32, 0.75); margin-top: 10px;">
            
            <!-- Section Header -->
            <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 12px; border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 16px;">
                <div style="display: flex; align-items: center; gap: 12px;">
                    <div style="width: 40px; height: 40px; border-radius: 10px; background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.25); display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                        <i data-lucide="award" style="color: var(--accent); width: 22px; height: 22px;"></i>
                    </div>
                    <div>
                        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                            <h3 style="margin: 0; font-size: 16px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.5px;">
                                ETF Intelligence &amp; Currency Score Report
                            </h3>
                            <span class="badge" style="background: rgba(212, 168, 75,0.12); color: var(--accent); border: 1px solid rgba(212, 168, 75,0.3); font-size: 10px; font-weight: 700; padding: 2px 8px;">
                                Unified 10-Factor Score (0–100)
                            </span>
                        </div>
                        <p style="margin: 4px 0 0 0; font-size: 11.5px; color: var(--text-muted); line-height: 1.4;">
                            Single canonical 10-factor quantitative score shared across Screener, Opportunity Scanner, Explorer, and the 20-Agent AI Investment Committee — cross-evaluated against currency exposure and FX sensitivity.
                        </p>
                    </div>
                </div>

                <!-- Export & Quick Actions -->
                <div style="display: flex; gap: 8px; align-items: center;">
                    <button type="button" id="btn-export-currency-scores-csv" class="action-btn" style="background: rgba(46, 194, 130, 0.1); border: 1px solid rgba(46, 194, 130, 0.3); color: #2ec282; padding: 6px 12px; border-radius: 8px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;" title="Export filtered scores to CSV">
                        <i data-lucide="download" style="width: 12px; height: 12px;"></i> Export CSV
                    </button>
                    <button type="button" id="btn-print-currency-scores" class="action-btn" style="background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(255, 255, 255, 0.1); color: var(--text-secondary); padding: 6px 12px; border-radius: 8px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;" title="Print or save as PDF">
                        <i data-lucide="printer" style="width: 12px; height: 12px;"></i> Print Report
                    </button>
                </div>
            </div>

            <!-- Summary KPI Cards -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px;">
                <div class="stat-bubble" style="background: rgba(0,0,0,0.3); padding: 10px 14px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center;">
                    <div>
                        <span style="display: block; font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">Total Evaluated</span>
                        <span style="font-size: 16px; font-weight: 800; color: var(--text-primary);">${totalCount} ETFs</span>
                    </div>
                    <i data-lucide="layers" style="width: 20px; height: 20px; color: var(--accent); opacity: 0.8;"></i>
                </div>

                <div class="stat-bubble" style="background: rgba(0,0,0,0.3); padding: 10px 14px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center;">
                    <div>
                        <span style="display: block; font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">Universe Avg Score</span>
                        <span style="font-size: 16px; font-weight: 800; color: #d4a84b;">${avgScore} <span style="font-size: 11px; color: var(--text-muted); font-weight: 600;">/ 100</span></span>
                    </div>
                    <i data-lucide="gauge" style="width: 20px; height: 20px; color: #d4a84b; opacity: 0.8;"></i>
                </div>

                <div class="stat-bubble" style="background: rgba(0,0,0,0.3); padding: 10px 14px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center;">
                    <div>
                        <span style="display: block; font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">Currency Profile</span>
                        <span style="font-size: 14px; font-weight: 800; color: var(--text-primary);">
                            ${zarPct}% <span style="font-size: 10px; color: var(--text-muted);">ZAR</span> · ${offshorePct}% <span style="font-size: 10px; color: var(--accent);">Offshore</span>
                        </span>
                    </div>
                    <i data-lucide="globe" style="width: 20px; height: 20px; color: #d4a84b; opacity: 0.8;"></i>
                </div>

                <div class="stat-bubble" style="background: rgba(0,0,0,0.3); padding: 10px 14px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center;">
                    <div>
                        <span style="display: block; font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">Top Ranked ETF</span>
                        <span style="font-size: 14px; font-weight: 800; color: #2ec282;">${topEtf ? topEtf.ticker : "--"} (${topEtf ? topEtf.score : "--"}/100)</span>
                    </div>
                    <i data-lucide="trending-up" style="width: 20px; height: 20px; color: #2ec282; opacity: 0.8;"></i>
                </div>
            </div>

            <!-- Filters & Controls Bar -->
            <div style="display: flex; flex-direction: column; gap: 10px; background: rgba(0,0,0,0.25); padding: 12px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.06);">
                <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center; justify-content: space-between;">
                    
                    <!-- Search Input -->
                    <div style="position: relative; flex: 1; min-width: 200px; max-width: 320px;">
                        <i data-lucide="search" style="position: absolute; left: 10px; top: 50%; transform: translateY(-50%); width: 13px; height: 13px; color: var(--text-muted);"></i>
                        <input
                            type="text"
                            id="currency-report-search"
                            value="${escapeHtml(reportState.searchQuery)}"
                            placeholder="Filter by ticker or name..."
                            style="width: 100%; padding: 6px 10px 6px 30px; font-size: 11.5px; background: rgba(0,0,0,0.4); border: 1px solid var(--border-color); border-radius: 6px; color: var(--text-primary); outline: none;"
                        />
                    </div>

                    <!-- Currency Filter Chips -->
                    <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                        <button type="button" class="currency-filter-btn ${reportState.selectedCurrency === 'all' ? 'active' : ''}" data-curr="all">All Currencies</button>
                        <button type="button" class="currency-filter-btn ${reportState.selectedCurrency === 'zar' ? 'active' : ''}" data-curr="zar">🇿🇦 ZAR Domestic</button>
                        <button type="button" class="currency-filter-btn ${reportState.selectedCurrency === 'usd' ? 'active' : ''}" data-curr="usd">🇺🇸 USD Hard Cur</button>
                        <button type="button" class="currency-filter-btn ${reportState.selectedCurrency === 'eur' ? 'active' : ''}" data-curr="eur">🇪🇺 EUR / Global</button>
                        <button type="button" class="currency-filter-btn ${reportState.selectedCurrency === 'commodity' ? 'active' : ''}" data-curr="commodity">🪙 Bullion Hedge</button>
                    </div>

                    <!-- Quality Tier Filter -->
                    <div style="display: flex; align-items: center; gap: 6px;">
                        <label for="currency-report-tier" style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Tier:</label>
                        <select id="currency-report-tier" style="padding: 5px 8px; font-size: 11px; background: rgba(0,0,0,0.4); border: 1px solid var(--border-color); border-radius: 6px; color: var(--text-primary); outline: none;">
                            <option value="all" ${reportState.selectedTier === 'all' ? 'selected' : ''}>All Tiers</option>
                            <option value="ELITE" ${reportState.selectedTier === 'ELITE' ? 'selected' : ''}>🟢 Elite (75–100)</option>
                            <option value="STRONG" ${reportState.selectedTier === 'STRONG' ? 'selected' : ''}>🔵 Strong (65–74)</option>
                            <option value="MODERATE" ${reportState.selectedTier === 'MODERATE' ? 'selected' : ''}>🟡 Moderate (55–64)</option>
                            <option value="CAUTION" ${reportState.selectedTier === 'CAUTION' ? 'selected' : ''}>🔴 Caution (&lt;55)</option>
                        </select>
                    </div>

                    <!-- Strategy Focus & Weighting Selector -->
                    <div style="display: flex; align-items: center; gap: 6px;">
                        <label for="currency-report-preset" style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Focus &amp; Weighting:</label>
                        <select id="currency-report-preset" style="padding: 5px 8px; font-size: 11px; background: rgba(0,0,0,0.4); border: 1px solid var(--border-color); border-radius: 6px; color: var(--text-primary); outline: none;">
                            <option value="balanced" ${reportState.activePreset === 'balanced' ? 'selected' : ''}>Balanced (All Universe)</option>
                            <option value="growth" ${reportState.activePreset === 'growth' ? 'selected' : ''}>🚀 Growth &amp; Momentum (1Y Ret ≥ 8%)</option>
                            <option value="income" ${reportState.activePreset === 'income' ? 'selected' : ''}>💰 Income &amp; Yield (Yield ≥ 2.5%)</option>
                            <option value="low_cost" ${reportState.activePreset === 'low_cost' ? 'selected' : ''}>🏷️ Fee-Conscious (TER ≤ 0.35%)</option>
                            <option value="defensive" ${reportState.activePreset === 'defensive' ? 'selected' : ''}>🛡️ Defensive &amp; Preservation</option>
                        </select>
                    </div>
                </div>
            </div>

            <!-- Scored Report Table -->
            <div style="overflow-x: auto; border: 1px solid var(--border-color); border-radius: 10px; background: rgba(0,0,0,0.2);">
                <table class="currency-score-table" style="width: 100%; border-collapse: collapse; text-align: left; font-size: 11.5px;">
                    <thead>
                        <tr style="border-bottom: 1px solid var(--border-color); background: rgba(255,255,255,0.02); color: var(--text-muted); font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px;">
                            <th style="padding: 10px 12px; width: 45px;">Rank</th>
                            <th style="padding: 10px 12px; width: 85px; cursor: pointer;" id="th-sort-ticker">
                                Ticker ${getSortIndicator("ticker")}
                            </th>
                            <th style="padding: 10px 12px;">Fund Name &amp; Issuer</th>
                            <th style="padding: 10px 12px; width: 110px;">Asset Class</th>
                            <th style="padding: 10px 12px; width: 125px;">Currency Profile</th>
                            <th style="padding: 10px 12px; width: 140px; cursor: pointer;" id="th-sort-score">
                                Unified Score (10F) ${getSortIndicator("score")}
                            </th>
                            <th style="padding: 10px 12px; width: 65px; cursor: pointer;" id="th-sort-ter">
                                TER Fee ${getSortIndicator("ter")}
                            </th>
                            <th style="padding: 10px 12px; width: 85px; cursor: pointer;" id="th-sort-return">
                                1Y Return ${getSortIndicator("return")}
                            </th>
                            <th style="padding: 10px 12px;">FX Sensitivity / Thesis</th>
                            <th style="padding: 10px 12px; width: 90px; text-align: right;">Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${filtered.length === 0 ? `
                            <tr>
                                <td colspan="10" style="padding: 30px; text-align: center; color: var(--text-muted);">
                                    No ETFs match your current search and currency filters.
                                </td>
                            </tr>
                        ` : pageItems.map((item, idx) => {
                            const globalRank = startIndex + idx + 1;
                            const r250Display = item.r250 !== null ? `${item.r250 >= 0 ? '+' : ''}${item.r250.toFixed(1)}%` : "N/A";
                            const r250Color = item.r250 !== null ? (item.r250 >= 0 ? "#2ec282" : "#e55661") : "var(--text-muted)";
                            const scoreBarWidth = Math.max(10, Math.min(100, item.score));

                            return `
                                <tr class="currency-score-row" data-ticker="${item.ticker}" onclick="window.openScoreBreakdownModal('${item.ticker}')" style="border-bottom: 1px solid rgba(255,255,255,0.04); transition: background 0.15s ease; cursor: pointer;">
                                    <td style="padding: 10px 12px; font-weight: 700; color: var(--text-muted); font-size: 11px;">#${globalRank}</td>
                                    <td style="padding: 10px 12px;">
                                        <button type="button" class="btn-inspect-score" onclick="event.stopPropagation(); window.openScoreBreakdownModal('${item.ticker}');" data-ticker="${item.ticker}" style="background: rgba(212, 168, 75, 0.08); border: 1px solid rgba(212, 168, 75, 0.25); color: var(--accent); font-weight: 800; font-size: 11.5px; padding: 2px 7px; border-radius: 4px; cursor: pointer;" title="Inspect Intelligence Score">
                                            ${item.ticker}
                                        </button>
                                    </td>
                                    <td style="padding: 10px 12px;">
                                        <div style="font-weight: 600; color: var(--text-primary); line-height: 1.2;">${escapeHtml(item.name)}</div>
                                        <div style="font-size: 10px; color: var(--text-muted); margin-top: 2px;">${escapeHtml(item.issuer)}</div>
                                    </td>
                                    <td style="padding: 10px 12px;">
                                        <span class="badge ${item.currencyProfile.fxBadgeClass}" style="font-size: 9.5px; padding: 2px 6px;">${item.assetClass}</span>
                                    </td>
                                    <td style="padding: 10px 12px;">
                                        <span style="display: inline-flex; align-items: center; gap: 4px; font-weight: 600; color: var(--text-secondary); font-size: 11px;">
                                            ${item.currencyProfile.currencyBadge}
                                        </span>
                                    </td>
                                    <td style="padding: 10px 12px;">
                                        <div style="display: flex; align-items: center; gap: 8px;">
                                            <span style="display: inline-block; width: 28px; font-weight: 800; font-size: 13px; color: ${item.ratingColor};">
                                                ${item.score}
                                            </span>
                                            <div style="flex: 1; height: 5px; background: rgba(255,255,255,0.06); border-radius: 3px; overflow: hidden; max-width: 60px;">
                                                <div style="width: ${scoreBarWidth}%; height: 100%; background: ${item.ratingColor}; border-radius: 3px;"></div>
                                            </div>
                                            <span style="font-size: 9.5px; font-weight: 800; color: ${item.ratingColor}; background: rgba(255,255,255,0.04); padding: 1px 5px; border-radius: 3px; border: 1px solid ${item.ratingColor}33;">
                                                ${item.rating}
                                            </span>
                                        </div>
                                    </td>
                                    <td style="padding: 10px 12px; font-weight: 600; color: var(--text-secondary);">
                                        ${item.ter ? item.ter.toFixed(2) + '%' : '0.00%'}
                                    </td>
                                    <td style="padding: 10px 12px; font-weight: 700; color: ${r250Color};">
                                        ${r250Display}
                                    </td>
                                    <td style="padding: 10px 12px; font-size: 10.5px; color: var(--text-muted);">
                                        ${item.currencyProfile.fxSensitivity}
                                    </td>
                                    <td style="padding: 10px 12px; text-align: right; white-space: nowrap;">
                                        <button type="button" class="btn-inspect-score" onclick="event.stopPropagation(); window.openScoreBreakdownModal('${item.ticker}');" data-ticker="${item.ticker}" style="background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.3); color: var(--accent); padding: 4px 8px; border-radius: 4px; font-size: 10.5px; font-weight: 700; cursor: pointer; margin-right: 4px;" title="View 9-pillar score breakdown">
                                            Breakdown
                                        </button>
                                        <a href="explorer.html?ticker=${item.ticker}" onclick="event.stopPropagation();" style="display: inline-block; text-decoration: none; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-secondary); padding: 4px 8px; border-radius: 4px; font-size: 10.5px; font-weight: 600; cursor: pointer;" title="Open full profile in ETF Explorer">
                                            Explore ↗
                                        </a>
                                    </td>
                                </tr>
                            `;
                        }).join("")}
                    </tbody>
                </table>
            </div>

            <!-- Pagination Bar -->
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; font-size: 11px; color: var(--text-muted); padding-top: 4px;">
                <span>Showing ${filtered.length > 0 ? (startIndex + 1) : 0}–${Math.min(filtered.length, startIndex + reportState.pageSize)} of ${filtered.length} ETFs</span>
                <div style="display: flex; gap: 6px; align-items: center;">
                    <button type="button" id="btn-report-prev" ${reportState.currentPage <= 1 ? 'disabled' : ''} style="padding: 4px 10px; font-size: 11px; font-weight: 600; border-radius: 4px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-secondary); cursor: pointer;">Previous</button>
                    <span>Page ${reportState.currentPage} of ${totalPages}</span>
                    <button type="button" id="btn-report-next" ${reportState.currentPage >= totalPages ? 'disabled' : ''} style="padding: 4px 10px; font-size: 11px; font-weight: 600; border-radius: 4px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-secondary); cursor: pointer;">Next</button>
                </div>
            </div>
        </div>
    `;

    if (window.lucide) window.lucide.createIcons();

    // ── 4. Attach Event Listeners ────────────────────────────
    attachReportEventListeners(container, allScored);
}

function getSortIndicator(key) {
    if (reportState.sortKey !== key) {
        return `<span style="opacity: 0.3; margin-left: 3px;">↕</span>`;
    }
    return `<span style="color: var(--accent); margin-left: 3px;">${reportState.sortAsc ? '▲' : '▼'}</span>`;
}

function escapeHtml(str) {
    if (!str) return "";
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function attachReportEventListeners(container, allScored) {
    // Search input
    const searchInput = container.querySelector("#currency-report-search");
    if (searchInput) {
        let debounceTimer;
        searchInput.addEventListener("input", (e) => {
            const query = e.target.value;
            reportState.searchQuery = query;
            reportState.currentPage = 1;
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                renderCurrencyScoreReport();
                const reFocus = document.getElementById("currency-report-search");
                if (reFocus) {
                    reFocus.focus();
                    reFocus.setSelectionRange(reFocus.value.length, reFocus.value.length);
                }
            }, 120);
        });
    }

    // Currency filter buttons
    container.querySelectorAll(".currency-filter-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            reportState.selectedCurrency = btn.dataset.curr;
            reportState.currentPage = 1;
            renderCurrencyScoreReport();
        });
    });

    // Tier dropdown
    const tierSelect = container.querySelector("#currency-report-tier");
    if (tierSelect) {
        tierSelect.addEventListener("change", (e) => {
            reportState.selectedTier = e.target.value;
            reportState.currentPage = 1;
            renderCurrencyScoreReport();
        });
    }

    // Preset dropdown
    const presetSelect = container.querySelector("#currency-report-preset");
    if (presetSelect) {
        presetSelect.addEventListener("change", (e) => {
            reportState.activePreset = e.target.value;
            reportState.currentPage = 1;
            setIntelligenceWeightPreset(e.target.value);
            renderCurrencyScoreReport();
        });
    }

    // Sort headers
    const sortHeaders = [
        { id: "th-sort-ticker", key: "ticker" },
        { id: "th-sort-score", key: "score" },
        { id: "th-sort-ter", key: "ter" },
        { id: "th-sort-return", key: "return" }
    ];
    sortHeaders.forEach(({ id, key }) => {
        const th = container.querySelector(`#${id}`);
        if (th) {
            th.addEventListener("click", () => {
                if (reportState.sortKey === key) {
                    reportState.sortAsc = !reportState.sortAsc;
                } else {
                    reportState.sortKey = key;
                    reportState.sortAsc = (key === "ticker" || key === "ter");
                }
                renderCurrencyScoreReport();
            });
        }
    });

    // Pagination buttons
    const prevBtn = container.querySelector("#btn-report-prev");
    const nextBtn = container.querySelector("#btn-report-next");
    if (prevBtn) {
        prevBtn.addEventListener("click", () => {
            if (reportState.currentPage > 1) {
                reportState.currentPage--;
                renderCurrencyScoreReport();
            }
        });
    }
    if (nextBtn) {
        nextBtn.addEventListener("click", () => {
            reportState.currentPage++;
            renderCurrencyScoreReport();
        });
    }

    // Inspect buttons
    container.querySelectorAll(".btn-inspect-score").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const ticker = btn.dataset.ticker;
            openScoreBreakdownModal(ticker, allScored);
        });
    });

    // Export CSV
    const exportBtn = container.querySelector("#btn-export-currency-scores-csv");
    if (exportBtn) {
        exportBtn.addEventListener("click", () => {
            exportCurrencyScoresCsv(allScored);
        });
    }

    // Print
    const printBtn = container.querySelector("#btn-print-currency-scores");
    if (printBtn) {
        printBtn.addEventListener("click", () => {
            window.print();
        });
    }
}

/**
 * Generates and downloads a CSV report of the ETF scores and currency sensitivity
 */
export function exportCurrencyScoresCsv(allScored = null) {
    const list = allScored || getScoredEtfUniverse();
    if (!list || list.length === 0) return;

    const headers = [
        "Rank",
        "Ticker",
        "Name",
        "Issuer",
        "Asset Class",
        "Currency Exposure",
        "Quality Score",
        "Rating Tier",
        "TER (%)",
        "1Y Return (%)",
        "Distribution Yield (%)",
        "FX Sensitivity"
    ];

    const sorted = [...list].sort((a, b) => b.score - a.score);

    const rows = sorted.map((item, idx) => [
        idx + 1,
        `"${item.ticker}"`,
        `"${(item.name || '').replace(/"/g, '""')}"`,
        `"${(item.issuer || '').replace(/"/g, '""')}"`,
        `"${item.assetClass || ''}"`,
        `"${item.currencyProfile.currencyLabel}"`,
        item.score,
        `"${item.rating}"`,
        item.ter.toFixed(2),
        item.r250 !== null ? item.r250.toFixed(2) : "",
        item.yield.toFixed(2),
        `"${item.currencyProfile.fxSensitivity}"`
    ]);

    const csvContent = [headers.join(","), ...rows.map(r => r.join(","))].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `JSE_ETF_Currency_Score_Report_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

/**
 * Modal to inspect the 9-pillar score breakdown & currency impact for a selected ETF
 */
export function openScoreBreakdownModal(ticker, allScored = null) {
    const list = allScored || getScoredEtfUniverse();
    const item = list.find(x => x.ticker.toUpperCase() === ticker.toUpperCase());
    if (!item) return;

    let modal = document.getElementById("etf-score-breakdown-modal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "etf-score-breakdown-modal";
        document.body.appendChild(modal);
    }

    modal.className = "command-palette-overlay";
    modal.style.cssText = "position: fixed; inset: 0; z-index: 10020; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.78); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); padding: 20px;";

    const p = item.pillars || {};
    const pillarsList = Object.keys(p).map(k => p[k]);

    modal.innerHTML = `
        <div class="command-palette-modal glass-box" style="width: 100%; max-width: 580px; padding: 24px; border-radius: 16px; border: 1px solid rgba(212, 168, 75,0.35); background: #0d1527; box-shadow: 0 20px 50px rgba(0,0,0,0.8), 0 0 30px rgba(212, 168, 75,0.15); position: relative; max-height: 88vh; overflow-y: auto;">
            <button type="button" id="btn-close-score-modal" onclick="window.closeScoreBreakdownModal();" style="position: absolute; top: 16px; right: 16px; background: transparent; border: none; color: var(--text-muted); cursor: pointer; padding: 4px;" title="Close Modal (Esc)">
                <i data-lucide="x" style="width: 18px; height: 18px;"></i>
            </button>

            <!-- Header -->
            <div style="display: flex; align-items: center; gap: 14px; margin-bottom: 16px;">
                <div style="width: 50px; height: 50px; border-radius: 12px; background: ${item.ratingColor}22; border: 1px solid ${item.ratingColor}; display: flex; align-items: center; justify-content: center; font-size: 22px; font-weight: 900; color: ${item.ratingColor}; flex-shrink: 0;">
                    ${item.score}
                </div>
                <div>
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <h3 style="margin: 0; font-size: 17px; font-weight: 800; color: var(--text-primary);">[${item.ticker}] ${escapeHtml(item.name)}</h3>
                        <span style="font-size: 10px; font-weight: 800; color: ${item.ratingColor}; background: ${item.ratingColor}22; border: 1px solid ${item.ratingColor}; padding: 2px 7px; border-radius: 4px;">
                            ${item.rating}
                        </span>
                    </div>
                    <div style="font-size: 11.5px; color: var(--text-muted); margin-top: 3px;">
                        ${item.issuer} · ${item.assetClass} · ${item.currencyProfile.currencyLabel}
                    </div>
                </div>
            </div>

            <!-- Currency Sensitivity Card -->
            <div style="background: rgba(212, 168, 75, 0.04); border: 1px solid rgba(212, 168, 75, 0.2); border-radius: 10px; padding: 12px; margin-bottom: 16px;">
                <div style="font-size: 11px; font-weight: 700; color: var(--accent); text-transform: uppercase; margin-bottom: 6px; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="globe" style="width: 13px; height: 13px;"></i> Currency Sensitivity &amp; Macro Role
                </div>
                <p style="font-size: 11.5px; color: var(--text-secondary); margin: 0; line-height: 1.4;">
                    <strong>Exposure Profile:</strong> ${item.currencyProfile.currencyBadge} ${item.currencyProfile.currencyLabel}.<br>
                    <strong>Macro Dynamics:</strong> ${item.currencyProfile.fxSensitivity}.
                </p>
            </div>

            <!-- 10-Factor Unified Breakdown -->
            <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin: 0 0 10px 0;">
                <h4 style="font-size: 11.5px; font-weight: 800; text-transform: uppercase; color: var(--text-muted); letter-spacing: 0.5px; margin: 0;">
                    Unified 10-Factor Quantitative Breakdown
                </h4>
                <div style="display: flex; gap: 6px; flex-wrap: wrap; font-size: 10px;">
                    ${item.riskScore != null ? `<span style="padding: 2px 7px; border-radius: 4px; background: rgba(245,158,11,0.14); border: 1px solid rgba(245,158,11,0.35); color: #fbbf24; font-weight: 700;">Independent Risk: ${item.riskScore}/100 (${item.riskLevel || 'Moderate'})</span>` : ''}
                    ${item.evidenceCoveragePct != null ? `<span style="padding: 2px 7px; border-radius: 4px; background: rgba(212, 168, 75,0.10); border: 1px solid rgba(212, 168, 75,0.28); color: var(--accent); font-weight: 700;">Evidence: ${item.evidenceCoveragePct}%</span>` : ''}
                </div>
            </div>
            <div style="display: flex; flex-direction: column; gap: 8px; margin-bottom: 20px;">
                ${pillarsList.map(pillar => {
                    const isMissing = pillar.status === "missing";
                    const pct = isMissing ? 0 : (pillar.pct || Math.round((pillar.score / (pillar.max || 1)) * 100));
                    const valLabel = isMissing
                        ? "N/A (Weight Renormalized)"
                        : `${pillar.rawScore != null ? pillar.rawScore.toFixed(0) : pct}/100 · wt ${pillar.weightPct ?? pillar.max}%`;
                    return `
                        <div style="background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.05); padding: 8px 12px; border-radius: 8px; opacity: ${isMissing ? 0.6 : 1};">
                            <div style="display: flex; justify-content: space-between; align-items: center; font-size: 11px; margin-bottom: 4px;">
                                <span style="font-weight: 700; color: var(--text-primary);">${pillar.name}</span>
                                <span style="font-weight: 800; color: var(--accent);">${valLabel}</span>
                            </div>
                            <div style="height: 5px; background: rgba(255,255,255,0.08); border-radius: 3px; overflow: hidden; margin-bottom: 4px;">
                                <div style="width: ${pct}%; height: 100%; background: linear-gradient(90deg, #d4a84b, #d4a84b); border-radius: 3px;"></div>
                            </div>
                            <div style="font-size: 10px; color: var(--text-muted);">${pillar.desc || ''}</div>
                        </div>
                    `;
                }).join("")}
            </div>

            <!-- Direct Navigation Action Buttons -->
            <div style="display: flex; gap: 10px; justify-content: flex-end; align-items: center; border-top: 1px solid rgba(255,255,255,0.06); padding-top: 14px;">
                <button type="button" onclick="window.closeScoreBreakdownModal();" style="padding: 7px 12px; font-size: 11.5px; font-weight: 600; border-radius: 6px; background: transparent; border: 1px solid var(--border-color); color: var(--text-muted); cursor: pointer;">
                    Close
                </button>
                <a href="compare.html?ticker=${item.ticker}" style="display: inline-flex; align-items: center; gap: 4px; padding: 7px 13px; font-size: 11.5px; font-weight: 700; border-radius: 6px; background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.3); color: var(--accent); text-decoration: none; cursor: pointer;">
                    Compare ETF
                </a>
                <a href="explorer.html?ticker=${item.ticker}" style="display: inline-flex; align-items: center; gap: 4px; padding: 7px 13px; font-size: 11.5px; font-weight: 700; border-radius: 6px; background: rgba(46, 194, 130, 0.15); border: 1px solid rgba(46, 194, 130, 0.35); color: #2ec282; text-decoration: none; cursor: pointer;">
                    Open in Explorer ↗
                </a>
            </div>
        </div>
    `;

    modal.classList.remove("hide");
    modal.style.display = "flex";
    if (window.lucide) window.lucide.createIcons();

    modal.onclick = (e) => {
        if (e.target === modal) {
            window.closeScoreBreakdownModal();
        }
    };
}

export function closeScoreBreakdownModal() {
    const modal = document.getElementById("etf-score-breakdown-modal");
    if (modal) {
        modal.classList.add("hide");
        modal.style.display = "none";
    }
}

// Global escape key handler for modal
if (typeof window !== "undefined") {
    if (typeof window.addEventListener === "function") {
        window.addEventListener("keydown", (e) => {
            if (e.key === "Escape") {
                closeScoreBreakdownModal();
            }
        });
    }

    window.renderCurrencyScoreReport = renderCurrencyScoreReport;
    window.getScoredEtfUniverse = getScoredEtfUniverse;
    window.exportCurrencyScoresCsv = exportCurrencyScoresCsv;
    window.openScoreBreakdownModal = openScoreBreakdownModal;
    window.closeScoreBreakdownModal = closeScoreBreakdownModal;
}
