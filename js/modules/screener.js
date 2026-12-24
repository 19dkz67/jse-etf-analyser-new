/**
 * js/modules/screener.js
 * DISCOVER -> ETF Screener & Research Engine:
 * - Multi-factor screening by ETF Quality Score (0–100), costs, trailing returns,
 *   risk metrics, distribution yields, Reg 28 status, and smart presets
 * - Searchable, sortable, and filterable ETF Quality Score column
 * - Integrated 9 Institutional ETF Rankings & Customisable 5-Pillar Weights
 */

import { state, saveCustomAllocations, saveCompareList } from "../core/state.js";
import { enhanceWorkspaceTaxonomyDropdowns } from "../core/taxonomyPicker.js";
import {
    calculateEtfQualityScore,
    renderQualityScoreBadge,
    renderEtfResearchRankingsHtml,
    getCustomQualityWeights,
    PILLAR_KEYS
} from "./etfQualityScore.js";

const SCREENER_PRESETS = [
    {
        id: "elite-quality",
        name: "⭐ Elite Quality (75+)",
        desc: "Quality Score ≥ 75",
        filter: (_e, q) => (q?.total ?? 0) >= 75
    },
    {
        id: "low-cost",
        name: "💎 Low Cost Leaders",
        desc: "TER ≤ 0.25%",
        filter: (e) => (parseFloat(e.ter || 1.0)) <= 0.25
    },
    {
        id: "top-performers",
        name: "🚀 Top 1Y Outperformers",
        desc: "1-Yr Return ≥ 15%",
        filter: (e) => (parseFloat(e.r250 || -100)) >= 15.0
    },
    {
        id: "high-yield",
        name: "💰 Dividend Income",
        desc: "Yield ≥ 4.0%",
        filter: (e) => (parseFloat(e.yield || 0)) >= 4.0
    },
    {
        id: "reg28-core",
        name: "🇿🇦 Reg 28 Domestic Core",
        desc: "SA Equity & Bonds (Retirement Eligible)",
        filter: (e) => {
            const isForeign = (e.assetClass || "").toLowerCase().includes("global") ||
                              e.ticker.includes("500") || e.ticker.includes("WDM") ||
                              e.ticker.includes("4IR") || e.ticker.includes("EM") || e.ticker.includes("WORLD");
            return !isForeign;
        }
    },
    {
        id: "global-diversifiers",
        name: "🌍 Global Offshore",
        desc: "Asset Class: Global Equity",
        filter: (e) => e.assetClass === "Global Equity"
    },
    {
        id: "low-volatility",
        name: "🛡️ Capital Preservation",
        desc: "Risk: Low or Fixed Income",
        filter: (e) => e.risk === "Low" || e.assetClass === "Fixed Income"
    },
    {
        id: "commodities",
        name: "⛏️ Commodities & Gold",
        desc: "Commodities & Resources",
        filter: (e) => e.assetClass === "Commodities" || (e.name && e.name.toLowerCase().includes("gold"))
    }
];

let activeScreenerPreset = null;
let screenerFilters = {
    search: "",
    assetClass: "all",
    issuer: "all",
    reg28: "all",
    maxTer: 1.5,
    minReturn1y: -30,
    minYield: 0,
    minQualityScore: 0,
    qualityTier: "all", // "all" | "ELITE" | "STRONG" | "MODERATE" | "CAUTION"
    risk: "all",
    sortBy: "quality-desc"
};

let activeScreenerSubTab = "factors"; // "factors" | "rankings" | "intelligence"

export function setScreenerSubTab(tab) {
    if (tab === "factors" || tab === "rankings" || tab === "intelligence") {
        activeScreenerSubTab = tab;
        renderScreenerView();
    }
}
if (typeof window !== "undefined") window.setScreenerSubTab = setScreenerSubTab;

/**
 * Pure filtering & sorting function supporting search, filter, and sort by ETF Quality Score.
 */
export function filterAndSortScreenerEtfs(allEtfs = [], filters = screenerFilters, presetId = activeScreenerPreset) {
    // Pre-compute deterministic quality score once per ETF
    const scoredPairs = (allEtfs || []).map(e => ({
        etf: e,
        quality: calculateEtfQualityScore(e, { etfsUniverse: allEtfs })
    }));

    const filtered = scoredPairs.filter(({ etf: e, quality: q }) => {
        // Preset filter
        if (presetId) {
            const p = SCREENER_PRESETS.find(pr => pr.id === presetId);
            if (p && !p.filter(e, q)) return false;
        }

        // Search query: matches ticker, name, issuer, AND quality score/grade/tier (e.g. "A+", "elite", "75+", ">=80")
        if (filters.search && String(filters.search).trim()) {
            const rawQ = String(filters.search).trim().toLowerCase();
            const minScoreMatch = rawQ.match(/^(?:>=|score\s*>=\s*)?(\d{1,3})\+?$/);
            if (minScoreMatch) {
                const threshold = parseInt(minScoreMatch[1], 10);
                const matchesScore = q.total >= threshold;
                const matchesText = String(e.ticker || "").toLowerCase().includes(rawQ) ||
                    String(e.name || "").toLowerCase().includes(rawQ);
                if (!matchesScore && !matchesText) return false;
            } else {
                const matches = String(e.ticker || "").toLowerCase().includes(rawQ) ||
                    String(e.name || "").toLowerCase().includes(rawQ) ||
                    String(e.issuer || "").toLowerCase().includes(rawQ) ||
                    String(q.grade || "").toLowerCase() === rawQ ||
                    String(q.rating || "").toLowerCase().includes(rawQ) ||
                    String(q.tier || "").toLowerCase().includes(rawQ) ||
                    String(q.total) === rawQ;
                if (!matches) return false;
            }
        }

        // Asset Class
        if (filters.assetClass && filters.assetClass !== "all" && e.assetClass !== filters.assetClass) {
            return false;
        }

        // Issuer
        if (filters.issuer && filters.issuer !== "all" && e.issuer !== filters.issuer) {
            return false;
        }

        // Max TER
        const terVal = parseFloat(e.ter || 0);
        if (filters.maxTer != null && terVal > filters.maxTer) return false;

        // Min 1Y Return
        const ret1y = parseFloat(e.r250 ?? -100);
        if (filters.minReturn1y != null && ret1y < filters.minReturn1y) return false;

        // Min Yield
        const yieldVal = parseFloat(e.yield || 0);
        if (filters.minYield != null && yieldVal < filters.minYield) return false;

        // Min Quality Score filter
        if (filters.minQualityScore != null && q.total < filters.minQualityScore) {
            return false;
        }

        // Quality Tier filter
        if (filters.qualityTier && filters.qualityTier !== "all" && q.rating !== filters.qualityTier) {
            return false;
        }

        // Reg 28 statutory status
        if (filters.reg28 === "compliant" || filters.reg28 === "foreign") {
            const isForeign = (e.assetClass || "").toLowerCase().includes("global") ||
                              e.ticker.includes("500") || e.ticker.includes("WDM") ||
                              e.ticker.includes("4IR") || e.ticker.includes("EM") || e.ticker.includes("WORLD");
            if (filters.reg28 === "compliant" && isForeign) return false;
            if (filters.reg28 === "foreign" && !isForeign) return false;
        }

        // Risk
        if (filters.risk && filters.risk !== "all" && e.risk !== filters.risk) {
            return false;
        }

        return true;
    });

    // Sort Results
    filtered.sort((a, b) => {
        const sort = filters.sortBy || "quality-desc";
        if (sort === "quality-desc") return (b.quality.totalExact - a.quality.totalExact) || (parseFloat(a.etf.ter || 0) - parseFloat(b.etf.ter || 0));
        if (sort === "quality-asc") return (a.quality.totalExact - b.quality.totalExact);
        if (sort === "volume-desc") return (b.etf.volume || 0) - (a.etf.volume || 0);
        if (sort === "volume-asc") return (a.etf.volume || 0) - (b.etf.volume || 0);
        if (sort === "ter-asc") return (parseFloat(a.etf.ter || 0)) - (parseFloat(b.etf.ter || 0));
        if (sort === "ter-desc") return (parseFloat(b.etf.ter || 0)) - (parseFloat(a.etf.ter || 0));
        if (sort === "r250-desc") return (parseFloat(b.etf.r250 ?? -100)) - (parseFloat(a.etf.r250 ?? -100));
        if (sort === "r250-asc") return (parseFloat(a.etf.r250 ?? -100)) - (parseFloat(b.etf.r250 ?? -100));
        if (sort === "yield-desc") return (parseFloat(b.etf.yield || 0)) - (parseFloat(a.etf.yield || 0));
        if (sort === "yield-asc") return (parseFloat(a.etf.yield || 0)) - (parseFloat(b.etf.yield || 0));
        if (sort === "ticker-asc") return a.etf.ticker.localeCompare(b.etf.ticker);
        if (sort === "ticker-desc") return b.etf.ticker.localeCompare(a.etf.ticker);
        return 0;
    });

    return filtered;
}

export function initScreenerModule() {
    renderScreenerView();
}

export function renderScreenerView() {
    const container = document.getElementById("screener-panel");
    if (!container) return;

    const allEtfs = (typeof window !== "undefined" && window.etfs) || state?.etfs || [];
    const uniqueClasses = [...new Set(allEtfs.map(e => e.assetClass).filter(Boolean))].sort();
    const hasAssetClassSelected = Boolean(screenerFilters.assetClass && screenerFilters.assetClass !== "all");

    // Gate dependent dropdowns until Asset Class is selected; clear dependent values when Asset Class is "all"
    if (!hasAssetClassSelected) {
        screenerFilters.issuer = "all";
        screenerFilters.qualityTier = "all";
        screenerFilters.reg28 = "all";
    }

    const assetClassPool = hasAssetClassSelected
        ? allEtfs.filter(e => e.assetClass === screenerFilters.assetClass)
        : allEtfs;

    // Scoped options strictly from the selected Asset Class pool
    const uniqueIssuers = [...new Set(assetClassPool.map(e => e.issuer).filter(Boolean))].sort();
    if (screenerFilters.issuer !== "all" && !uniqueIssuers.includes(screenerFilters.issuer)) {
        screenerFilters.issuer = "all";
    }

    const isForeignEtf = (e) => {
        const ac = String(e?.assetClass || "").toLowerCase();
        const tk = String(e?.ticker || "").toUpperCase();
        return ac.includes("global") || tk.includes("500") || tk.includes("WDM") || tk.includes("4IR") || tk.includes("EM") || tk.includes("WORLD");
    };
    const scopedForeignCount = assetClassPool.filter(isForeignEtf).length;
    const scopedDomesticCount = assetClassPool.length - scopedForeignCount;
    if (screenerFilters.reg28 === "foreign" && scopedForeignCount === 0) screenerFilters.reg28 = "all";
    if (screenerFilters.reg28 === "compliant" && scopedDomesticCount === 0) screenerFilters.reg28 = "all";

    const scopedTierCounts = { ELITE: 0, STRONG: 0, MODERATE: 0, CAUTION: 0 };
    assetClassPool.forEach(e => {
        const q = calculateEtfQualityScore(e, { etfsUniverse: allEtfs });
        if (q?.rating && Object.prototype.hasOwnProperty.call(scopedTierCounts, q.rating)) {
            scopedTierCounts[q.rating]++;
        }
    });
    if (screenerFilters.qualityTier !== "all" && (scopedTierCounts[screenerFilters.qualityTier] || 0) === 0) {
        screenerFilters.qualityTier = "all";
    }

    const activeWeights = getCustomQualityWeights();

    const filteredScored = filterAndSortScreenerEtfs(allEtfs, screenerFilters, activeScreenerPreset);
    const filteredEtfs = filteredScored.map(x => x.etf);

    const presetsHtml = SCREENER_PRESETS.map(p => `
        <button type="button" class="screener-preset-btn ${activeScreenerPreset === p.id ? "active" : ""}" data-preset="${p.id}" style="padding: 7px 12px; border-radius: 8px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px; transition: all 0.2s ease; background: ${activeScreenerPreset === p.id ? "rgba(212, 168, 75, 0.15)" : "rgba(255, 255, 255, 0.04)"}; border: 1px solid ${activeScreenerPreset === p.id ? "rgba(212, 168, 75, 0.4)" : "var(--border-color)"}; color: ${activeScreenerPreset === p.id ? "#d4a84b" : "var(--text-secondary)"};">
            <span>${p.name}</span>
            <span style="font-size: 9.5px; opacity: 0.7;">(${p.desc})</span>
        </button>
    `).join("");

    const sortArrow = (baseKey) => {
        if (screenerFilters.sortBy === `${baseKey}-desc`) return `<span style="color:var(--accent); margin-left:3px;">▼</span>`;
        if (screenerFilters.sortBy === `${baseKey}-asc`) return `<span style="color:var(--accent); margin-left:3px;">▲</span>`;
        return `<span style="opacity:0.35; margin-left:3px;">↕</span>`;
    };

    const rowsHtml = filteredScored.map(({ etf: e, quality: q }) => {
        const ter = parseFloat(e.ter || 0);
        const r1m = parseFloat(e.r30 || 0);
        const r1y = parseFloat(e.r250 || 0);
        const yld = parseFloat(e.yield || 0);

        const r1mColor = r1m >= 0 ? "#2ec282" : "#e55661";
        const r1mSign = r1m >= 0 ? "+" : "";
        const r1yColor = r1y >= 0 ? "#2ec282" : "#e55661";
        const r1ySign = r1y >= 0 ? "+" : "";

        const isCompared = window.selectedEtfs && window.selectedEtfs.includes(e.ticker);
        const isWatched = typeof window.isTickerInWatchlist === "function" && window.isTickerInWatchlist(e.ticker);
        const starFill = isWatched ? "#f59e0b" : "none";
        const starColor = isWatched ? "#f59e0b" : "var(--text-muted)";
        const starTitle = isWatched ? "Remove from Watchlist" : "Add to Watchlist";

        const fmtVol = (typeof window.formatVolume === "function") ? window.formatVolume(e.volume || e.dailyVolume) : (e.volume || 0).toLocaleString("en-ZA");
        const fmtVolZar = (typeof window.formatVolumeZar === "function") ? window.formatVolumeZar(e.dailyVolumeZar || e.adtvZar) : `R ${(e.dailyVolumeZar || 0).toLocaleString("en-ZA")}`;

        const pSummary = PILLAR_KEYS.map(k => Math.round(q.pillars[k]?.rawScore ?? 0)).join("/");

        return `
            <tr data-ticker="${e.ticker}" data-quality-score="${q.total}" class="${isWatched ? "is-watchlist-item" : ""}" style="border-bottom: 1px solid rgba(255,255,255,0.05); font-size: 11.5px; transition: background 0.15s ease;">
                <td style="padding: 10px 10px; font-weight: 800; color: #d4a84b;">
                    <div style="display: inline-flex; align-items: center; gap: 6px;">
                        <button type="button" class="btn-watchlist-toggle ${isWatched ? "is-watching" : ""}" data-watchlist-ticker="${e.ticker}" title="${starTitle}" onclick="event.stopPropagation(); window.toggleWatchlist && window.toggleWatchlist('${e.ticker}');">
                            <i data-lucide="star" style="width: 13px; height: 13px; fill: ${starFill}; color: ${starColor};"></i>
                        </button>
                        <span>${e.ticker}</span>
                    </div>
                </td>
                <td style="padding: 10px 10px;">
                    <div style="font-weight: 600; color: var(--text-primary); line-height: 1.2;">${e.name}</div>
                    <div style="font-size: 10px; color: var(--text-muted); margin-top: 2px;">${e.issuer}</div>
                </td>
                <td style="padding: 10px 10px; white-space: nowrap;">
                    <div style="display:flex; flex-direction:column; align-items:flex-start; gap:3px;">
                        ${renderQualityScoreBadge(q)}
                        <span style="font-size:9px; color:var(--text-muted); font-family:monospace;" title="5 Pillars: Performance / Cost / Risk / Fund Quality / Diversification">P/C/R/Q/D: ${pSummary}</span>
                    </div>
                </td>
                <td style="padding: 10px 10px; white-space: nowrap;"><span class="badge" style="background: rgba(212, 168, 75,0.08); color: var(--accent); border: 1px solid rgba(212, 168, 75,0.2); font-size: 10px;">${e.assetClass || "Equity"}</span></td>
                <td style="padding: 10px 10px;" title="Daily Volume: ${(e.volume || 0).toLocaleString("en-ZA")} shares (Turnover: ${fmtVolZar})">
                    <span style="font-weight: 700; color: #38bdf8; display: block;">${fmtVol}</span>
                    <span style="font-size: 9.5px; color: var(--text-muted);">${fmtVolZar}</span>
                </td>
                <td style="padding: 10px 10px; font-weight: 700; color: ${ter <= 0.35 ? "#2ec282" : "#f59e0b"};">${ter.toFixed(2)}%</td>
                <td style="padding: 10px 10px; font-weight: 600; color: ${r1mColor};">${r1mSign}${r1m.toFixed(1)}%</td>
                <td style="padding: 10px 10px; font-weight: 800; color: ${r1yColor};">${r1ySign}${r1y.toFixed(1)}%</td>
                <td style="padding: 10px 10px; font-weight: 600; color: #d8b4fe;">${yld.toFixed(1)}%</td>
                <td style="padding: 10px 10px;"><span class="risk-badge risk-${(e.risk || "medium").toLowerCase()}">${e.risk || "Med"}</span></td>
                <td style="padding: 10px 10px; text-align: right;">
                    <div style="display: flex; align-items: center; justify-content: flex-end; gap: 5px;">
                        <button type="button" class="btn-screener-compare" data-ticker="${e.ticker}" style="padding: 4px 8px; background: ${isCompared ? "rgba(212, 168, 75, 0.2)" : "rgba(255,255,255,0.05)"}; border: 1px solid ${isCompared ? "#d4a84b" : "var(--border-color)"}; color: ${isCompared ? "#d4a84b" : "var(--text-secondary)"}; border-radius: 4px; font-size: 10px; font-weight: 700; cursor: pointer;" title="Toggle Comparison">
                            <i data-lucide="${isCompared ? "check" : "arrow-left-right"}" style="width: 10px; height: 10px;"></i> ${isCompared ? "Compared" : "Compare"}
                        </button>
                        <button type="button" class="btn-screener-view" data-ticker="${e.ticker}" style="padding: 4px 8px; background: rgba(212, 168, 75, 0.08); border: 1px solid rgba(212, 168, 75, 0.25); color: var(--accent); border-radius: 4px; font-size: 10px; font-weight: 700; cursor: pointer;" title="Open in ETF Explorer">
                            <i data-lucide="bar-chart-2" style="width: 10px; height: 10px;"></i>
                        </button>
                        <button type="button" class="btn-screener-add-builder" data-ticker="${e.ticker}" style="padding: 4px 8px; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border-color); color: var(--text-secondary); border-radius: 4px; font-size: 10px; font-weight: 600; cursor: pointer;" title="Add to Custom Portfolio">
                            <i data-lucide="plus" style="width: 10px; height: 10px;"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join("");

    container.innerHTML = `
        <div class="panel-header" style="border-bottom: 1px solid var(--border-color); padding-bottom: 14px; flex-wrap: wrap; gap: 10px;">
            <div class="panel-title-group">
                <i data-lucide="sliders-horizontal" class="panel-title-icon" style="color: var(--accent);"></i>
                <div>
                    <h2 style="margin: 0; font-size: 16px; font-weight: 800;">Advanced ETF Screener &amp; Quantitative Research Engine</h2>
                    <span style="font-size: 11px; color: var(--text-secondary);">Searchable, sortable &amp; filterable 5-Pillar ETF Quality Score (0–100) · 9 Institutional Rankings · Customisable Weights</span>
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <span class="badge" style="background: rgba(212, 168, 75, 0.1); color: var(--accent); border: 1px solid rgba(212, 168, 75, 0.3); font-size: 11px; font-weight: 700;">
                    ${filteredEtfs.length} / ${allEtfs.length} ETFs Match
                </span>
                <button type="button" onclick="window.openQualityWeightCustomiserModal && window.openQualityWeightCustomiserModal()" style="background: rgba(212, 168, 75,0.12); border: 1px solid rgba(212, 168, 75,0.35); color: var(--accent); padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer;" title="Customise 5-Pillar Scoring Weights (Perf ${activeWeights.performance}% · Cost ${activeWeights.cost}% · Risk ${activeWeights.risk}% · Qual ${activeWeights.fundQuality}% · Div ${activeWeights.diversification}%)">
                    ⚖️ Customise Weights
                </button>
                <button type="button" id="btn-screener-reset" style="background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-muted); padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 600; cursor: pointer;">
                    Reset Filters
                </button>
            </div>
        </div>

        <!-- Screener Sub-Navigation Switcher -->
        <div class="screener-nav-tabs" style="display: flex; gap: 10px; margin: 14px 0 16px 0; border-bottom: 1px solid var(--border-color); padding-bottom: 12px; flex-wrap: wrap;">
            <button type="button" class="screener-nav-tab-btn ${activeScreenerSubTab === "factors" ? "active" : ""}" id="btn-subnav-factors" style="padding: 8px 16px; font-size: 11.5px; font-weight: 700; border-radius: 6px; border: 1px solid ${activeScreenerSubTab === "factors" ? "rgba(212, 168, 75,0.4)" : "var(--border-color)"}; background: ${activeScreenerSubTab === "factors" ? "var(--accent)" : "rgba(255,255,255,0.04)"}; color: ${activeScreenerSubTab === "factors" ? "#000" : "var(--text-secondary)"}; cursor: pointer; display: flex; align-items: center; gap: 8px;">
                <i data-lucide="sliders-horizontal" style="width: 14px; height: 14px;"></i> Multi-Factor Screener
            </button>
            <button type="button" class="screener-nav-tab-btn ${activeScreenerSubTab === "rankings" ? "active" : ""}" id="btn-subnav-rankings" style="padding: 8px 16px; font-size: 11.5px; font-weight: 700; border-radius: 6px; border: 1px solid ${activeScreenerSubTab === "rankings" ? "rgba(212, 168, 75,0.4)" : "var(--border-color)"}; background: ${activeScreenerSubTab === "rankings" ? "var(--accent)" : "rgba(255,255,255,0.04)"}; color: ${activeScreenerSubTab === "rankings" ? "#000" : "var(--text-secondary)"}; cursor: pointer; display: flex; align-items: center; gap: 8px;">
                <i data-lucide="trophy" style="width: 14px; height: 14px;"></i> 9 Institutional Rankings
                <span class="badge" style="background: ${activeScreenerSubTab === "rankings" ? "rgba(0,0,0,0.2)" : "rgba(46, 194, 130,0.18)"}; color: ${activeScreenerSubTab === "rankings" ? "#000" : "#2ec282"}; font-size: 9.5px; padding: 2px 6px; border-radius: 4px; font-weight: 800;">5-Pillar</span>
            </button>
            <button type="button" class="screener-nav-tab-btn ${activeScreenerSubTab === "intelligence" ? "active" : ""}" id="btn-subnav-intelligence" style="padding: 8px 16px; font-size: 11.5px; font-weight: 700; border-radius: 6px; border: 1px solid ${activeScreenerSubTab === "intelligence" ? "rgba(212, 168, 75,0.4)" : "var(--border-color)"}; background: ${activeScreenerSubTab === "intelligence" ? "var(--accent)" : "rgba(255,255,255,0.04)"}; color: ${activeScreenerSubTab === "intelligence" ? "#000" : "var(--text-secondary)"}; cursor: pointer; display: flex; align-items: center; gap: 8px;">
                <i data-lucide="shield-check" style="width: 14px; height: 14px;"></i> ETF Intelligence &amp; Currency Scores
            </button>
            <button type="button" class="screener-nav-tab-btn" id="btn-subnav-open-scanner" onclick="window.switchTabTo ? window.switchTabTo('scanner') : (window.location.href = 'scanner.html')" style="padding: 8px 16px; font-size: 11.5px; font-weight: 700; border-radius: 6px; border: 1px solid rgba(212, 168, 75,0.35); background: rgba(212, 168, 75,0.08); color: var(--accent); cursor: pointer; display: flex; align-items: center; gap: 8px;">
                <i data-lucide="radar" style="width: 14px; height: 14px;"></i> Opportunity Scanner 2.0
            </button>
        </div>

        <!-- SECTION 1: MULTI-FACTOR SCREENER -->
        <div id="screener-factors-section" style="display: ${activeScreenerSubTab === "factors" ? "block" : "none"};">
            <div style="padding: 14px 0; border-bottom: 1px solid rgba(255,255,255,0.06); display: flex; flex-direction: column; gap: 10px;">
                <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Smart Screener Presets:</span>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">${presetsHtml}</div>
            </div>

            <!-- Multi-Factor Filter Controls Grid -->
            <div style="padding: 16px; background: rgba(0,0,0,0.2); border-radius: 10px; border: 1px solid var(--border-color); margin-top: 14px; display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 14px;">
                <!-- Search (including Quality Score / Grade / Tier) -->
                <div>
                    <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 4px;">Search (ETF, Grade or Score)</label>
                    <input type="text" id="screener-search-input" value="${screenerFilters.search}" placeholder="Ticker, issuer, A+, Elite, 75+..." style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; color: var(--text-primary); padding: 6px 10px; font-size: 11px; box-sizing: border-box;">
                </div>

                <!-- Min Quality Score Slider -->
                <div>
                    <div style="display: flex; justify-content: space-between; font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">
                        <span>Min Quality Score</span>
                        <span style="color: #2ec282;" id="screener-min-quality-val">${screenerFilters.minQualityScore}+ / 100</span>
                    </div>
                    <input type="range" id="screener-quality-slider" min="0" max="90" step="5" value="${screenerFilters.minQualityScore}" style="width: 100%; accent-color: #2ec282;">
                </div>

                <!-- Asset Class (Primary Gate — unlocks dependent filter dropdowns) -->
                <div>
                    <label style="font-size: 10px; font-weight: 700; color: var(--accent); text-transform: uppercase; display: block; margin-bottom: 4px;">1. Asset Class</label>
                    <select id="screener-class-select" style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; color: var(--text-primary); padding: 6px 10px; font-size: 11px;">
                        <option value="all">All Asset Classes</option>
                        ${uniqueClasses.map(c => `<option value="${c}" ${screenerFilters.assetClass === c ? "selected" : ""}>${c}</option>`).join("")}
                    </select>
                </div>

                <!-- Issuer (Unlocked & scoped once Asset Class is selected) -->
                <div>
                    <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 4px;">Fund Issuer</label>
                    <select id="screener-issuer-select" ${!hasAssetClassSelected ? "disabled" : ""} style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; color: var(--text-primary); padding: 6px 10px; font-size: 11px;">
                        <option value="all">All Issuers</option>
                        ${uniqueIssuers.map(i => `<option value="${i}" ${screenerFilters.issuer === i ? "selected" : ""}>${i}</option>`).join("")}
                    </select>
                </div>

                <!-- Quality Tier Filter (Unlocked & scoped once Asset Class is selected) -->
                <div>
                    <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 4px;">Quality Tier</label>
                    <select id="screener-quality-tier-select" ${!hasAssetClassSelected ? "disabled" : ""} style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; color: var(--text-primary); padding: 6px 10px; font-size: 11px;">
                        <option value="all" ${screenerFilters.qualityTier === "all" ? "selected" : ""}>All Quality Tiers</option>
                        ${scopedTierCounts.ELITE > 0 ? `<option value="ELITE" ${screenerFilters.qualityTier === "ELITE" ? "selected" : ""}>🟢 Elite Quality (75–100 · A+)</option>` : ""}
                        ${scopedTierCounts.STRONG > 0 ? `<option value="STRONG" ${screenerFilters.qualityTier === "STRONG" ? "selected" : ""}>🔵 Strong Quality (65–74 · A)</option>` : ""}
                        ${scopedTierCounts.MODERATE > 0 ? `<option value="MODERATE" ${screenerFilters.qualityTier === "MODERATE" ? "selected" : ""}>🟡 Moderate Quality (55–64 · B)</option>` : ""}
                        ${scopedTierCounts.CAUTION > 0 ? `<option value="CAUTION" ${screenerFilters.qualityTier === "CAUTION" ? "selected" : ""}>🔴 Below Average (&lt;55 · C)</option>` : ""}
                    </select>
                </div>

                <!-- Regulation 28 Status (Unlocked & scoped once Asset Class is selected) -->
                <div>
                    <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 4px;">Regulation 28 Status</label>
                    <select id="screener-reg28-select" ${!hasAssetClassSelected ? "disabled" : ""} style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; color: var(--text-primary); padding: 6px 10px; font-size: 11px;">
                        <option value="all" ${screenerFilters.reg28 === "all" ? "selected" : ""}>All Regulations</option>
                        ${scopedDomesticCount > 0 ? `<option value="compliant" ${screenerFilters.reg28 === "compliant" ? "selected" : ""}>🇿🇦 Reg 28 Domestic Core</option>` : ""}
                        ${scopedForeignCount > 0 ? `<option value="foreign" ${screenerFilters.reg28 === "foreign" ? "selected" : ""}>🌍 Offshore (45% Allowance)</option>` : ""}
                    </select>
                </div>

                <!-- Max TER Slider -->
                <div>
                    <div style="display: flex; justify-content: space-between; font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">
                        <span>Max TER Fee</span>
                        <span style="color: #d4a84b;" id="screener-max-ter-val">${screenerFilters.maxTer.toFixed(2)}%</span>
                    </div>
                    <input type="range" id="screener-ter-slider" min="0.10" max="1.50" step="0.05" value="${screenerFilters.maxTer}" style="width: 100%; accent-color: var(--accent);">
                </div>

                <!-- Min 1Y Return Slider -->
                <div>
                    <div style="display: flex; justify-content: space-between; font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">
                        <span>Min 1Y Return</span>
                        <span style="color: #2ec282;" id="screener-min-ret-val">${screenerFilters.minReturn1y}%</span>
                    </div>
                    <input type="range" id="screener-return-slider" min="-20" max="40" step="5" value="${screenerFilters.minReturn1y}" style="width: 100%; accent-color: #2ec282;">
                </div>

                <!-- Sort By -->
                <div>
                    <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 4px;">Sort Results By</label>
                    <select id="screener-sort-select" style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; color: var(--text-primary); padding: 6px 10px; font-size: 11px;">
                        <option value="quality-desc" ${screenerFilters.sortBy === "quality-desc" ? "selected" : ""}>ETF Quality Score (High → Low)</option>
                        <option value="quality-asc" ${screenerFilters.sortBy === "quality-asc" ? "selected" : ""}>ETF Quality Score (Low → High)</option>
                        <option value="ter-asc" ${screenerFilters.sortBy === "ter-asc" ? "selected" : ""}>Lowest TER (Cost)</option>
                        <option value="volume-desc" ${screenerFilters.sortBy === "volume-desc" ? "selected" : ""}>Highest Daily Volume</option>
                        <option value="r250-desc" ${screenerFilters.sortBy === "r250-desc" ? "selected" : ""}>Highest 1Y Return</option>
                        <option value="yield-desc" ${screenerFilters.sortBy === "yield-desc" ? "selected" : ""}>Highest Dividend Yield</option>
                        <option value="ticker-asc" ${screenerFilters.sortBy === "ticker-asc" ? "selected" : ""}>Ticker (A-Z)</option>
                    </select>
                </div>
            </div>

            <!-- Institutional Bulk Action Toolbar -->
            <div class="screener-bulk-actions-bar" style="margin-top: 14px; padding: 10px 14px; background: rgba(212, 168, 75, 0.04); border: 1px solid rgba(212, 168, 75, 0.2); border-radius: 8px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;">
                <div style="display: flex; align-items: center; gap: 8px;">
                    <i data-lucide="sparkles" style="width: 14px; height: 14px; color: var(--accent);"></i>
                    <span style="font-size: 11.5px; font-weight: 700; color: var(--text-primary);">
                        Workflow Handoffs <span style="font-weight: 500; color: var(--text-muted);">(${filteredEtfs.length} funds matching)</span>:
                    </span>
                </div>
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <button type="button" id="btn-screener-compare-top" class="action-btn secondary" style="background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-primary); padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                        <i data-lucide="arrow-left-right" style="width: 12px; height: 12px; color: var(--accent);"></i> Compare Top 5
                    </button>
                    <button type="button" id="btn-screener-build-portfolio" class="action-btn primary" style="background: linear-gradient(135deg, #d4a84b 0%, #b88b31 100%); color: #000; border: none; padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 800; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                        <i data-lucide="briefcase" style="width: 12px; height: 12px;"></i> Build Portfolio (Top 5)
                    </button>
                    <button type="button" id="btn-screener-send-optimizer" class="action-btn secondary" style="background: rgba(212, 168, 75, 0.12); border: 1px solid rgba(212, 168, 75, 0.35); color: var(--accent); padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                        <i data-lucide="sliders" style="width: 12px; height: 12px;"></i> Send to Optimizer
                    </button>
                    <button type="button" id="btn-screener-export-csv" class="action-btn secondary" style="background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-secondary); padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 600; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                        <i data-lucide="download" style="width: 12px; height: 12px;"></i> Export CSV
                    </button>
                </div>
            </div>

            <!-- Screener Results Table with Searchable, Sortable & Filterable ETF Quality Score Column -->
            <div style="overflow-x: auto; margin-top: 16px;">
                <table class="screener-results-table" style="width: 100%; border-collapse: collapse; text-align: left;">
                    <thead>
                        <tr style="border-bottom: 2px solid var(--border-color); font-size: 10px; text-transform: uppercase; color: var(--text-muted); letter-spacing: 0.5px; background: rgba(0,0,0,0.2);">
                            <th class="screener-sort-th" data-sort="ticker" style="padding: 10px; cursor: pointer;">Ticker ${sortArrow("ticker")}</th>
                            <th style="padding: 10px;">Fund Name &amp; Issuer</th>
                            <th class="screener-sort-th" data-sort="quality" style="padding: 10px; cursor: pointer; color: var(--accent);" title="Click to sort by 5-Pillar Quantitative ETF Quality Score (0–100)">Quality Score ${sortArrow("quality")}</th>
                            <th style="padding: 10px; white-space: nowrap; min-width: 100px;">Asset Class</th>
                            <th class="screener-sort-th" data-sort="volume" style="padding: 10px; cursor: pointer;">Daily Vol ${sortArrow("volume")}</th>
                            <th class="screener-sort-th" data-sort="ter" style="padding: 10px; cursor: pointer;">Net TER ${sortArrow("ter")}</th>
                            <th style="padding: 10px;">1M Ret</th>
                            <th class="screener-sort-th" data-sort="r250" style="padding: 10px; cursor: pointer;">1Y Ret ${sortArrow("r250")}</th>
                            <th class="screener-sort-th" data-sort="yield" style="padding: 10px; cursor: pointer;">Div Yield ${sortArrow("yield")}</th>
                            <th style="padding: 10px;">Risk</th>
                            <th style="padding: 10px; text-align: right;">Actions</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rowsHtml || `<tr><td colspan="11" style="text-align:center; padding:30px; color:var(--text-muted);">No ETFs match the selected screening criteria.</td></tr>`}
                    </tbody>
                </table>
            </div>
        </div>

        <!-- SECTION 2: 9 INSTITUTIONAL ETF RANKINGS -->
        <div id="screener-rankings-section" class="etf-rankings-mount" style="display: ${activeScreenerSubTab === "rankings" ? "block" : "none"}; margin-top: 10px;">
            ${activeScreenerSubTab === "rankings" ? renderEtfResearchRankingsHtml() : ""}
        </div>

        <!-- SECTION 3: ETF INTELLIGENCE & CURRENCY SCORE REPORT -->
        <div id="currency-score-report-container" style="display: ${activeScreenerSubTab === "intelligence" ? "block" : "none"}; margin-top: 10px;"></div>
    `;

    if (activeScreenerSubTab === "intelligence" && window.renderCurrencyScoreReport) {
        window.renderCurrencyScoreReport();
    }

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    if (window.updateWatchlistStarButtons) window.updateWatchlistStarButtons();

    attachScreenerEventListeners();
}

function attachScreenerEventListeners() {
    const btnFactors = document.getElementById("btn-subnav-factors");
    const btnRankings = document.getElementById("btn-subnav-rankings");
    const btnIntel = document.getElementById("btn-subnav-intelligence");

    if (btnFactors) btnFactors.onclick = () => setScreenerSubTab("factors");
    if (btnRankings) btnRankings.onclick = () => setScreenerSubTab("rankings");
    if (btnIntel) btnIntel.onclick = () => setScreenerSubTab("intelligence");

    // Clickable Sort Headers
    document.querySelectorAll(".screener-sort-th").forEach(th => {
        th.addEventListener("click", () => {
            const key = th.dataset.sort;
            if (!key) return;
            const defaultDir = (key === "ter" || key === "ticker") ? "asc" : "desc";
            if (screenerFilters.sortBy === `${key}-desc`) screenerFilters.sortBy = `${key}-asc`;
            else if (screenerFilters.sortBy === `${key}-asc`) screenerFilters.sortBy = `${key}-desc`;
            else screenerFilters.sortBy = `${key}-${defaultDir}`;
            renderScreenerView();
        });
    });

    // Preset buttons
    document.querySelectorAll(".screener-preset-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const pId = btn.dataset.preset;
            activeScreenerPreset = (activeScreenerPreset === pId) ? null : pId;
            renderScreenerView();
        });
    });

    // Reset button
    const resetBtn = document.getElementById("btn-screener-reset");
    if (resetBtn) {
        resetBtn.addEventListener("click", () => {
            activeScreenerPreset = null;
            screenerFilters = {
                search: "",
                assetClass: "all",
                issuer: "all",
                reg28: "all",
                maxTer: 1.5,
                minReturn1y: -30,
                minYield: 0,
                minQualityScore: 0,
                qualityTier: "all",
                risk: "all",
                sortBy: "quality-desc"
            };
            renderScreenerView();
        });
    }

    const searchInput = document.getElementById("screener-search-input");
    if (searchInput) {
        searchInput.addEventListener("input", (e) => {
            const caret = e.target.selectionStart;
            screenerFilters.search = e.target.value;
            renderScreenerView();
            const refreshed = document.getElementById("screener-search-input");
            if (refreshed) {
                refreshed.focus();
                try { refreshed.setSelectionRange(caret, caret); } catch (_) {}
            }
        });
    }

    const qSlider = document.getElementById("screener-quality-slider");
    if (qSlider) {
        qSlider.addEventListener("input", (e) => {
            screenerFilters.minQualityScore = parseInt(e.target.value, 10) || 0;
            renderScreenerView();
        });
    }

    const qTierSelect = document.getElementById("screener-quality-tier-select");
    if (qTierSelect) {
        qTierSelect.addEventListener("change", (e) => {
            screenerFilters.qualityTier = e.target.value;
            renderScreenerView();
        });
    }

    const classSelect = document.getElementById("screener-class-select");
    if (classSelect) {
        classSelect.addEventListener("change", (e) => {
            screenerFilters.assetClass = e.target.value;
            // Reset dependent filters cleanly whenever Asset Class changes
            screenerFilters.issuer = "all";
            screenerFilters.qualityTier = "all";
            screenerFilters.reg28 = "all";
            renderScreenerView();
        });
    }

    const issuerSelect = document.getElementById("screener-issuer-select");
    if (issuerSelect) {
        issuerSelect.addEventListener("change", (e) => {
            screenerFilters.issuer = e.target.value;
            renderScreenerView();
        });
    }

    const reg28Select = document.getElementById("screener-reg28-select");
    if (reg28Select) {
        reg28Select.addEventListener("change", (e) => {
            screenerFilters.reg28 = e.target.value;
            renderScreenerView();
        });
    }

    const terSlider = document.getElementById("screener-ter-slider");
    if (terSlider) {
        terSlider.addEventListener("input", (e) => {
            screenerFilters.maxTer = parseFloat(e.target.value);
            renderScreenerView();
        });
    }

    const retSlider = document.getElementById("screener-return-slider");
    if (retSlider) {
        retSlider.addEventListener("input", (e) => {
            screenerFilters.minReturn1y = parseFloat(e.target.value);
            renderScreenerView();
        });
    }

    const sortSelect = document.getElementById("screener-sort-select");
    if (sortSelect) {
        sortSelect.addEventListener("change", (e) => {
            screenerFilters.sortBy = e.target.value;
            renderScreenerView();
        });
    }

    // Row Actions: Compare
    document.querySelectorAll(".btn-screener-compare").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const ticker = btn.dataset.ticker;
            if (ticker) {
                if (!window.selectedEtfs || window.selectedEtfs.length === 0) {
                    window.selectedEtfs = window.getCompareList ? window.getCompareList() : ["STX40", "SYG500", "GLD"];
                }
                if (window.selectedEtfs.includes(ticker)) {
                    window.selectedEtfs = window.selectedEtfs.filter(t => t !== ticker);
                } else {
                    if (window.selectedEtfs.length >= 10) {
                        alert("You can compare up to 10 ETFs simultaneously. Remove one to add another.");
                        return;
                    }
                    window.selectedEtfs.push(ticker);
                }
                if (window.saveCompareList) window.saveCompareList(window.selectedEtfs);
                if (window.updateComparisonChips) window.updateComparisonChips();
                if (window.drawComparisonChart) window.drawComparisonChart();
                renderScreenerView();
            }
        });
    });

    // Row Actions: View
    document.querySelectorAll(".btn-screener-view").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const ticker = btn.dataset.ticker;
            if (ticker && window.gotoEtfRegistry) {
                window.gotoEtfRegistry(ticker);
            }
        });
    });

    // Row Actions: Add to Builder
    document.querySelectorAll(".btn-screener-add-builder").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const ticker = btn.dataset.ticker;
            if (ticker) {
                if (!state.customAllocations) state.customAllocations = {};
                if (!state.customAllocations[ticker]) state.customAllocations[ticker] = 10;
                window.customAllocations = { ...state.customAllocations };
                saveCustomAllocations();
                if (window.switchTabTo) window.switchTabTo("portfolios");
            }
        });
    });

    // Bulk Workflow Actions
    const compareTopBtn = document.getElementById("btn-screener-compare-top");
    if (compareTopBtn) {
        compareTopBtn.addEventListener("click", () => {
            const top5 = Array.from(document.querySelectorAll(".screener-results-table tbody tr[data-ticker]"))
                .map(r => r.dataset.ticker).filter(Boolean).slice(0, 5);
            if (top5.length === 0) return;
            window.selectedEtfs = [...top5];
            if (typeof saveCompareList === "function") saveCompareList(top5);
            if (typeof state !== "undefined") state.compareList = [...top5];
            if (typeof window.switchTabTo === "function") window.switchTabTo("compare");
            else window.location.href = "compare.html";
        });
    }

    const buildPortfolioBtn = document.getElementById("btn-screener-build-portfolio");
    if (buildPortfolioBtn) {
        buildPortfolioBtn.addEventListener("click", () => {
            const top5 = Array.from(document.querySelectorAll(".screener-results-table tbody tr[data-ticker]"))
                .map(r => r.dataset.ticker).filter(Boolean).slice(0, 5);
            if (top5.length === 0) return;
            const equalWeight = parseFloat((100 / top5.length).toFixed(1));
            const allocations = {};
            let total = 0;
            top5.forEach((t, i) => {
                if (i === top5.length - 1) allocations[t] = parseFloat((100 - total).toFixed(1));
                else { allocations[t] = equalWeight; total += equalWeight; }
            });
            if (typeof state !== "undefined") {
                state.customAllocations = { ...allocations };
                state.guestPortfolioName = `Screened Basket (${top5.join(", ")})`;
                state.hasUnsavedGuestPortfolio = true;
            }
            window.customAllocations = { ...allocations };
            if (typeof saveCustomAllocations === "function") saveCustomAllocations();
            if (typeof window.switchTabTo === "function") window.switchTabTo("portfolios");
            else window.location.href = "portfolios.html";
        });
    }

    const sendOptBtn = document.getElementById("btn-screener-send-optimizer");
    if (sendOptBtn) {
        sendOptBtn.addEventListener("click", () => {
            const top = Array.from(document.querySelectorAll(".screener-results-table tbody tr[data-ticker]"))
                .map(r => r.dataset.ticker).filter(Boolean).slice(0, 8);
            if (top.length === 0) return;
            const equalWeight = parseFloat((100 / top.length).toFixed(1));
            const allocations = {};
            let total = 0;
            top.forEach((t, i) => {
                if (i === top.length - 1) allocations[t] = parseFloat((100 - total).toFixed(1));
                else { allocations[t] = equalWeight; total += equalWeight; }
            });
            if (typeof state !== "undefined") state.customAllocations = { ...allocations };
            window.customAllocations = { ...allocations };
            if (typeof saveCustomAllocations === "function") saveCustomAllocations();
            if (typeof window.switchTabTo === "function") window.switchTabTo("optimizer");
            else window.location.href = "optimizer.html";
        });
    }

    const exportCsvBtn = document.getElementById("btn-screener-export-csv");
    if (exportCsvBtn) {
        exportCsvBtn.addEventListener("click", () => {
            const matchingTickers = Array.from(document.querySelectorAll(".screener-results-table tbody tr[data-ticker]"))
                .map(r => r.dataset.ticker).filter(Boolean);
            const allEtfs = window.etfs || [];
            const list = matchingTickers.map(t => allEtfs.find(e => e.ticker === t)).filter(Boolean);
            exportScreenerToCsv(list);
        });
    }

    // Enhance Screener dropdowns with the cascading Taxonomy Popover Picker (scoped to active Asset Class)
    try {
        enhanceWorkspaceTaxonomyDropdowns(allEtfs, {
            screenerScopedPool: assetClassPool,
            screenerTierCounts: scopedTierCounts
        });
    } catch (_) {}
}

export function exportScreenerToCsv(filteredEtfs) {
    const list = (filteredEtfs && filteredEtfs.length > 0) ? filteredEtfs : (window.etfs || []);
    if (!list || list.length === 0) return;

    const headers = [
        "Ticker", "Fund Name", "Issuer", "Asset Class",
        "ETF Quality Score (0-100)", "Grade", "Quality Tier",
        "Performance Pillar", "Cost Efficiency Pillar", "Risk Pillar", "Fund Quality Pillar", "Diversification Pillar",
        "Net TER (%)", "1M Return (%)", "3M Return (%)", "1Y Return (%)",
        "Dividend Yield (%)", "Risk Category", "Reg 28 Eligible", "Last Updated"
    ];

    const rows = list.map(e => {
        const q = calculateEtfQualityScore(e);
        const isForeign = (e.assetClass || "").toLowerCase().includes("global") ||
                          e.ticker.includes("500") || e.ticker.includes("WDM") ||
                          e.ticker.includes("4IR") || e.ticker.includes("EM") || e.ticker.includes("WORLD");
        const reg28Status = isForeign ? "Foreign Allowance (45% max)" : "Domestic Compliant";
        return [
            `"${e.ticker}"`,
            `"${(e.name || "").replace(/"/g, '""')}"`,
            `"${(e.issuer || "").replace(/"/g, '""')}"`,
            `"${(e.assetClass || "Equity").replace(/"/g, '""')}"`,
            `"${q.total}"`,
            `"${q.grade}"`,
            `"${q.qualityTier}"`,
            `"${q.pillars.performance?.rawScore ?? ""}"`,
            `"${q.pillars.cost?.rawScore ?? ""}"`,
            `"${q.pillars.risk?.rawScore ?? ""}"`,
            `"${q.pillars.fundQuality?.rawScore ?? ""}"`,
            `"${q.pillars.diversification?.rawScore ?? ""}"`,
            `"${parseFloat(e.ter || 0).toFixed(2)}"`,
            `"${e.r30 != null ? parseFloat(e.r30).toFixed(2) : ""}"`,
            `"${e.r90 != null ? parseFloat(e.r90).toFixed(2) : ""}"`,
            `"${e.r250 != null ? parseFloat(e.r250).toFixed(2) : ""}"`,
            `"${parseFloat(e.yield || 0).toFixed(2)}"`,
            `"${e.risk || "Medium"}"`,
            `"${reg28Status}"`,
            `"${q.lastUpdatedDate || ""}"`
        ].join(",");
    });

    const csvContent = [headers.join(","), ...rows].join("\r\n");
    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `jse_screened_etfs_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

if (typeof window !== "undefined") {
    window.renderScreenerView = renderScreenerView;
    window.initScreenerModule = initScreenerModule;
    window.exportScreenerToCsv = exportScreenerToCsv;
}
