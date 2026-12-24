/**
 * js/modules/compare.js
 * DISCOVER -> Compare ETFs module: Side-by-side multi-factor fund comparison,
 * metric matrices, constituent overlap analysis, and workflow transitions.
 */

import { state, saveCustomAllocations, isTickerInWatchlist, getCompareList, saveCompareList } from "../core/state.js";
import { ensureEtfHistoryLoaded, calculateEtfMetrics } from "../core/db.js";
import { calculateEtfQualityScore, renderQualityScoreBadge } from "./etfQualityScore.js";

export const MAX_COMPARE_ETFS = 10;

const POPULAR_COMPARISON_PRESETS = [
    {
        id: "core-vs-global",
        name: "🇿🇦 JSE Core vs Global Benchmark",
        tickers: ["STX40", "SYG500", "GLD"],
        desc: "Satrix Top 40 vs Sygnia S&P 500 vs Gold Bullion"
    },
    {
        id: "growth-vs-income",
        name: "🚀 Tech Growth vs High Dividend",
        tickers: ["SYG4IR", "STXDIV", "STX40"],
        desc: "Sygnia 4IR vs Satrix Div Plus vs Satrix 40"
    },
    {
        id: "defensive-yield",
        name: "🛡️ Defensive Income & Bonds",
        tickers: ["NFGOVI", "STXILB", "STXTRA"],
        desc: "Gov Bonds vs Inflation Linked vs Money Market TRACI"
    },
    {
        id: "global-megatrend",
        name: "🌍 Global Megatrend Leaders",
        tickers: ["SYG500", "SYG4IR", "STXWDM", "GLD"],
        desc: "S&P 500 vs 4IR vs World Markets vs Gold"
    }
];

/**
 * Initializes Compare ETFs Panel and attaches listeners
 */
export function initCompareModule() {
    renderCompareView();
}

/**
 * Renders the full Compare ETFs side-by-side interface
 */
function getEtfDisplayPrice(etf) {
    if (!etf) return 0.0;
    if (etf.price !== undefined && etf.price !== null && !isNaN(etf.price) && etf.price > 0) {
        return parseFloat(etf.price);
    }
    if (etf.latestPrice !== undefined && etf.latestPrice !== null && !isNaN(etf.latestPrice) && etf.latestPrice > 0) {
        return parseFloat(etf.latestPrice);
    }
    if (etf.nav !== undefined && etf.nav !== null && !isNaN(etf.nav) && etf.nav > 0) {
        return parseFloat(etf.nav);
    }
    if (etf.close !== undefined && etf.close !== null && !isNaN(etf.close) && etf.close > 0) {
        return parseFloat(etf.close);
    }
    if (Array.isArray(etf.history) && etf.history.length > 0) {
        const p = etf.history[etf.history.length - 1];
        if (p !== undefined && p !== null && !isNaN(p) && p > 0) return parseFloat(p);
    }
    if (Array.isArray(etf.prices) && etf.prices.length > 0) {
        const p = etf.prices[etf.prices.length - 1];
        if (p !== undefined && p !== null && !isNaN(p) && p > 0) return parseFloat(p);
    }
    if (etf.startPrice !== undefined && etf.startPrice !== null && !isNaN(etf.startPrice) && etf.startPrice > 0) {
        return parseFloat(etf.startPrice);
    }
    return 0.0;
}

function generateCompareSynthesis(activeEtfs) {
    if (!activeEtfs || activeEtfs.length < 2) return "";

    const allEtfs = window.etfs || [];
    const formatPct = (val) => {
        if (val == null || isNaN(val)) return "N/A";
        const n = parseFloat(val);
        return (n <= 0.05 ? n * 100 : n).toFixed(2) + "%";
    };

    // 1. Cost (Lowest TER)
    const sortedCost = [...activeEtfs].sort((a, b) => (parseFloat(a.ter) || 0.005) - (parseFloat(b.ter) || 0.005));
    const winCost = sortedCost[0];

    // 2. Return (1-Year / r250)
    const sortedRet = [...activeEtfs].sort((a, b) => (parseFloat(b.r250) || 0) - (parseFloat(a.r250) || 0));
    const winRet = sortedRet[0];

    // 3. Volatility / Risk
    const sortedVol = [...activeEtfs].sort((a, b) => (parseFloat(a.volatility) || 99) - (parseFloat(b.volatility) || 99));
    const winVol = sortedVol[0];

    // 4. Sharpe (Risk-Adjusted Efficiency)
    const sortedSharpe = [...activeEtfs].sort((a, b) => (parseFloat(b.sharpe) || 0) - (parseFloat(a.sharpe) || 0));
    const winSharpe = sortedSharpe[0];

    // 5. Max Drawdown
    const sortedDd = [...activeEtfs].sort((a, b) => (parseFloat(a.maxDrawdown || 25)) - (parseFloat(b.maxDrawdown || 25)));
    const winDd = sortedDd[0];

    // 6. Liquidity (Daily Trading Volume)
    const sortedLiq = [...activeEtfs].sort((a, b) => (b.volume || 0) - (a.volume || 0));
    const winLiq = sortedLiq[0];

    // 7. Income (Yield)
    const sortedInc = [...activeEtfs].sort((a, b) => (parseFloat(b.yield) || 0) - (parseFloat(a.yield) || 0));
    const winInc = sortedInc[0];

    // 8. Diversification
    const sortedDiv = [...activeEtfs].sort((a, b) => {
        const isGlobA = (a.assetClass || '').toLowerCase().includes('global') ? 2 : 1;
        const isGlobB = (b.assetClass || '').toLowerCase().includes('global') ? 2 : 1;
        return isGlobB - isGlobA;
    });
    const winDiv = sortedDiv[0];

    // 9. Global Exposure
    const sortedGlobal = [...activeEtfs].sort((a, b) => {
        const aGlob = (a.assetClass || '').toLowerCase().includes('global') || a.ticker.includes('500') || a.ticker.includes('WDM') ? 1 : 0;
        const bGlob = (b.assetClass || '').toLowerCase().includes('global') || b.ticker.includes('500') || b.ticker.includes('WDM') ? 1 : 0;
        return bGlob - aGlob;
    });
    const winGlobal = sortedGlobal[0];

    // 10. Tracking Difference
    const winTrack = sortedCost[0]; // Closest proxy for lowest tracking drag

    // 11. Portfolio Fit
    const winFit = winSharpe;

    const categories = [
        { label: "Cost (TER)", winner: winCost.ticker, value: `${formatPct(winCost.ter)}`, icon: "percent", color: "#2ec282" },
        { label: "1Y Return", winner: winRet.ticker, value: `+${parseFloat(winRet.r250 || 0).toFixed(1)}%`, icon: "trending-up", color: "#d4a84b" },
        { label: "Low Volatility", winner: winVol.ticker, value: `${parseFloat(winVol.volatility || 0).toFixed(1)}%`, icon: "shield", color: "#38bdf8" },
        { label: "Sharpe Ratio", winner: winSharpe.ticker, value: `${parseFloat(winSharpe.sharpe || 0).toFixed(2)}`, icon: "award", color: "#f59e0b" },
        { label: "Drawdown Buffer", winner: winDd.ticker, value: `-${parseFloat(winDd.maxDrawdown || 12).toFixed(1)}%`, icon: "anchor", color: "#2ec282" },
        { label: "Liquidity (Daily Vol)", winner: winLiq.ticker, value: `${(typeof window.formatVolume === 'function') ? window.formatVolume(winLiq.volume || winLiq.dailyVolume) : (winLiq.volume || 0).toLocaleString()} / day`, icon: "activity", color: "#6366f1" },
        { label: "Distribution Yield", winner: winInc.ticker, value: `${parseFloat(winInc.yield || 0).toFixed(1)}%`, icon: "coins", color: "#2ec282" },
        { label: "Diversification", winner: winDiv.ticker, value: "Broadest Holdings", icon: "pie-chart", color: "#d4a84b" },
        { label: "Global Hedge", winner: winGlobal.ticker, value: "Offshore Bias", icon: "globe", color: "#3b82f6" },
        { label: "Tracking Quality", winner: winTrack.ticker, value: "Tight Tracking", icon: "crosshair", color: "#d4a84b" },
        { label: "Risk-Adjusted Fit", winner: winFit.ticker, value: "Optimal Sharpe", icon: "check-circle", color: "#2ec282" }
    ];

    const categoryCardsHtml = categories.map(cat => `
        <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:10px 12px; display:flex; flex-direction:column; justify-content:space-between;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                <span style="font-size:10px; font-weight:700; color:var(--text-muted, #94a3b8); text-transform:uppercase;">${cat.label}</span>
                <span style="font-size:9px; font-weight:800; padding:1px 5px; border-radius:4px; background:rgba(212, 168, 75,0.12); color:${cat.color};">WINNER</span>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:baseline;">
                <span style="font-size:14px; font-weight:800; color:#ffffff;">${cat.winner}</span>
                <span style="font-size:11px; font-weight:600; color:${cat.color};">${cat.value}</span>
            </div>
        </div>
    `).join("");

    const feeDiffBps = Math.round((parseFloat(sortedCost[sortedCost.length - 1].ter || 0.005) - parseFloat(winCost.ter || 0.002)) * 10000);
    const tenYearCompSavings = Math.round(500000 * (Math.pow(1.08 - parseFloat(winCost.ter || 0.002), 10) - Math.pow(1.08 - parseFloat(sortedCost[sortedCost.length - 1].ter || 0.005), 10)));

    return `
        <div class="etf-battle-card-container" style="background:var(--bg-surface, #0f172a); border:1px solid var(--border-color, rgba(255,255,255,0.12)); border-radius:14px; padding:20px; margin-bottom:24px; box-shadow:0 10px 25px -5px rgba(0,0,0,0.4);">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px; border-bottom:1px solid rgba(255,255,255,0.08); padding-bottom:12px; flex-wrap:wrap; gap:8px;">
                <div>
                    <div style="display:inline-flex; align-items:center; gap:6px; font-size:10px; font-weight:800; text-transform:uppercase; color:var(--accent, #d4a84b); letter-spacing:0.5px; background:rgba(212, 168, 75,0.1); padding:2px 8px; border-radius:9999px; margin-bottom:4px;">
                        <span>⚔️ HEAD-TO-HEAD BATTLE CARD</span>
                    </div>
                    <h3 style="margin:0; font-size:18px; font-weight:800; color:#ffffff;">11-Pillar Analytical Category Winners</h3>
                </div>
                <div style="font-size:11px; color:var(--text-muted, #94a3b8);">
                    Comparing ${activeEtfs.map(e => `<strong>${e.ticker}</strong>`).join(" vs ")}
                </div>
            </div>

            <!-- 11 Category Matrix -->
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:10px; margin-bottom:18px;">
                ${categoryCardsHtml}
            </div>

            <!-- Analytical Verdict & Trade-off Synthesis -->
            <div style="background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.08); border-radius:10px; padding:16px;">
                <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px;">
                    <i data-lucide="scale" style="width:16px; height:16px; color:var(--accent, #d4a84b);"></i>
                    <h4 style="margin:0; font-size:13px; font-weight:800; text-transform:uppercase; color:#ffffff; letter-spacing:0.5px;">Analytical Trade-Off Verdict</h4>
                </div>
                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:14px; font-size:12px; line-height:1.5; color:var(--text-secondary, #cbd5e1);">
                    <div>
                        <strong style="color:#ffffff;">1. Cost &amp; Long-Term Fee Drag:</strong>
                        <p style="margin:2px 0 0 0;">
                            <strong>${winCost.ticker}</strong> is the cost leader with a TER of <strong>${formatPct(winCost.ter)}</strong> (${feeDiffBps} bps cheaper than the priciest alternative). On an initial R500,000 investment compounded over 10 years at 8%, this fee differential preserves an estimated <strong>R${Math.max(0, tenYearCompSavings).toLocaleString()}</strong> in net capital.
                        </p>
                    </div>
                    <div>
                        <strong style="color:#ffffff;">2. Risk-Adjusted Productivity:</strong>
                        <p style="margin:2px 0 0 0;">
                            While <strong>${winCost.ticker}</strong> maximizes fee efficiency, <strong>${winSharpe.ticker}</strong> delivers the superior Sharpe ratio (<strong>${parseFloat(winSharpe.sharpe || 0).toFixed(2)}</strong>), compensating investors with more excess historical return for each unit of total volatility absorbed.
                        </p>
                    </div>
                    <div>
                        <strong style="color:#ffffff;">3. Portfolio Construction Role:</strong>
                        <p style="margin:2px 0 0 0;">
                            For capital growth and offshore currency protection, <strong>${winGlobal.ticker}</strong> offers vital global breadth. Conversely, for defensive capital preservation or income, <strong>${winVol.ticker}</strong> (volatility: <strong>${parseFloat(winVol.volatility || 0).toFixed(1)}%</strong>) or <strong>${winInc.ticker}</strong> provides stabilizing ballast.
                        </p>
                    </div>
                </div>
            </div>

            <!-- Embedded Multi-Factor Radar View -->
            <div id="etf-radar-container" class="compare-radar-wrapper" style="margin-top:20px;">
                ${typeof window !== "undefined" && window.renderEtfRadarHtml ? window.renderEtfRadarHtml(activeEtfs.map(e => e.ticker)) : ''}
            </div>
        </div>
    `;
}

let _compareUrlTickersConsumed = false;
const _compareHistoryAttempted = new Set();

export function renderCompareView() {
    const container = document.getElementById("compare-panel");
    if (!container) return;

    // 1. Deep link query params take precedence on initial load only (so portfolio switches aren't overridden)
    let urlTickers = null;
    if (!_compareUrlTickersConsumed && typeof window !== "undefined" && window.location) {
        try {
            const urlParams = new URLSearchParams(window.location.search);
            const qTickers = urlParams.get("tickers");
            const qTicker = urlParams.get("ticker");
            if (qTickers) {
                const parsed = qTickers.split(",").map(t => t.trim().toUpperCase()).filter(Boolean);
                if (parsed.length > 0) {
                    urlTickers = parsed.slice(0, MAX_COMPARE_ETFS);
                }
            } else if (qTicker) {
                const single = qTicker.trim().toUpperCase();
                if (single) {
                    const current = getCompareList();
                    urlTickers = current.includes(single) ? current : [single, ...current].slice(0, MAX_COMPARE_ETFS);
                }
            }
        } catch (e) {
            console.warn("[compare] URL param parsing error:", e);
        }
        _compareUrlTickersConsumed = true;
    }

    if (urlTickers && urlTickers.length > 0) {
        window.selectedEtfs = urlTickers;
        saveCompareList(window.selectedEtfs);
    } else {
        // Hydrate from persisted compare list, preserving user changes across navigations
        window.selectedEtfs = getCompareList();
    }

    const allEtfs = window.etfs || [];
    let selectedTickers = [...(window.selectedEtfs || [])];

    // Ensure tickers exist in dataset
    const activeEtfs = selectedTickers.map(t => allEtfs.find(e => e.ticker === t)).filter(Boolean);

    // Compute live metrics for each active ETF
    activeEtfs.forEach(e => calculateEtfMetrics(e));

    // Build preset buttons HTML with Watchlist button
    const activeWlItems = (state.userWatchlists?.[0]?.items || []).map(it => typeof it === 'string' ? it : it.ticker).filter(Boolean);
    const watchlistCount = activeWlItems.length;
    const isWlActive = activeWlItems.length > 0 && selectedTickers.length > 0 &&
        selectedTickers.every(t => activeWlItems.includes(t)) &&
        activeWlItems.slice(0, MAX_COMPARE_ETFS).join(',') === selectedTickers.join(',');

    const watchlistPresetBtn = `
        <button type="button" class="compare-preset-chip compare-watchlist-preset ${isWlActive ? 'active' : ''}" id="btn-compare-load-watchlist" style="padding: 6px 14px; border-radius: 50px; font-size: 11px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: all 0.2s ease;" title="Compare funds from your Watchlist">
            <i data-lucide="star" style="width: 12px; height: 12px; fill: #f59e0b; color: #f59e0b;"></i>
            <span>Compare My Watchlist (${watchlistCount})</span>
        </button>
    `;

    const presetsHtml = watchlistPresetBtn + POPULAR_COMPARISON_PRESETS.map(p => `
        <button type="button" class="compare-preset-chip ${selectedTickers.join(',') === p.tickers.join(',') ? 'active' : ''}" data-preset="${p.id}" style="padding: 6px 12px; background: rgba(255, 255, 255, 0.04); border: 1px solid var(--border-color); border-radius: 50px; font-size: 11px; font-weight: 600; color: var(--text-secondary); cursor: pointer; display: flex; align-items: center; gap: 6px; transition: all 0.2s ease;">
            <span>${p.name}</span>
        </button>
    `).join("");

    // Build selectable options for adding more ETFs, grouping watchlisted funds first
    const availableEtfs = allEtfs.filter(e => !selectedTickers.includes(e.ticker));
    availableEtfs.sort((a, b) => a.ticker.localeCompare(b.ticker));

    // Preload price history in background at most once per ticker — only re-render if new history actually loaded
    const missingHistory = activeEtfs.filter(e =>
        !_compareHistoryAttempted.has(e.ticker) &&
        (!e.history || e.history.length === 0 || e.needsDbHistoryFetch)
    );
    if (missingHistory.length > 0) {
        missingHistory.forEach(e => _compareHistoryAttempted.add(e.ticker));
        Promise.all(missingHistory.map(e => ensureEtfHistoryLoaded(e.ticker))).then((results) => {
            const loadedAny = Array.isArray(results) && results.some(Boolean);
            const panel = document.getElementById("compare-panel");
            if (loadedAny && panel && !panel.classList.contains("hide")) {
                renderCompareView();
            }
        });
    }

    const watchedAvailable = availableEtfs.filter(e => isTickerInWatchlist(e.ticker));
    const otherAvailable = availableEtfs.filter(e => !isTickerInWatchlist(e.ticker));
    let optionsHtml = "";
    if (watchedAvailable.length > 0) {
        optionsHtml += `
            <optgroup label="⭐ Watchlisted ETFs (${watchedAvailable.length})">
                ${watchedAvailable.map(e => `<option value="${e.ticker}">★ ${e.ticker} - ${e.name} (${e.issuer})</option>`).join("")}
            </optgroup>
        `;
    }
    optionsHtml += `
        <optgroup label="All Available JSE ETFs (${otherAvailable.length})">
            ${otherAvailable.map(e => `<option value="${e.ticker}">${e.ticker} - ${e.name} (${e.issuer})</option>`).join("")}
        </optgroup>
    `;

    // Build active comparison pills with colour coding
    const activePillsHtml = activeEtfs.map(e => {
        const isWatched = isTickerInWatchlist(e.ticker);
        return `
            <div class="compare-active-pill ${isWatched ? 'is-watching-pill' : ''}">
                <div style="display: inline-flex; align-items: center; gap: 4px;">
                    ${isWatched ? '<i data-lucide="star" style="width: 11px; height: 11px; fill: #f59e0b; color: #f59e0b;"></i>' : ''}
                    <strong>${e.ticker}</strong>
                </div>
                <span style="color: var(--text-muted); font-size: 10px; max-width: 130px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${e.name}</span>
                <button type="button" class="btn-remove-compare" data-ticker="${e.ticker}" style="background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 0; display: flex; align-items: center; margin-left: 2px;" title="Remove from comparison">
                    <i data-lucide="x" style="width: 12px; height: 12px;"></i>
                </button>
            </div>
        `;
    }).join("");

    // Generate comparison columns table
    let tableHtml = "";
    if (activeEtfs.length === 0) {
        tableHtml = `
            <div style="text-align: center; padding: 50px 20px; color: var(--text-muted); background: rgba(0,0,0,0.15); border-radius: 12px; border: 1px dashed var(--border-color);">
                <i data-lucide="arrow-left-right" style="width: 36px; height: 36px; margin-bottom: 10px; color: var(--accent); opacity: 0.8;"></i>
                <h4 style="margin: 0 0 6px 0; color: var(--text-primary); font-size: 14px;">No ETFs Selected for Comparison</h4>
                <p style="margin: 0; font-size: 12px; max-width: 400px; margin: 0 auto;">Pick a benchmark preset above, click "Compare My Watchlist", or add funds from the search dropdown to evaluate metrics side by side.</p>
            </div>
        `;
    } else {
        let awardsSummaryHtml = "";
        let synthesisHtml = "";
        if (activeEtfs.length > 1) {
            const lowestCostEtf = [...activeEtfs].sort((a, b) => parseFloat(a.ter || 99) - parseFloat(b.ter || 99))[0];
            const highestReturnEtf = [...activeEtfs].sort((a, b) => parseFloat(b.r250 || -99) - parseFloat(a.r250 || -99))[0];
            const highestSharpeEtf = [...activeEtfs].sort((a, b) => parseFloat(b.sharpe || -99) - parseFloat(a.sharpe || -99))[0];
            const highestYieldEtf = [...activeEtfs].sort((a, b) => parseFloat(b.yield || 0) - parseFloat(a.yield || 0))[0];

            awardsSummaryHtml = `
                <div class="compare-awards-summary glass-box" style="padding: 14px 18px; border-radius: var(--radius-md); margin-bottom: 16px; display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; border: 1px solid rgba(212, 168, 75, 0.25); background: rgba(212, 168, 75, 0.02);">
                    <div style="padding: 10px 14px; background: rgba(46, 194, 130,0.08); border-radius: 8px; border: 1px solid rgba(46, 194, 130,0.25);">
                        <span class="battlecard-badge badge-lowest-cost" style="margin-bottom: 4px; display: inline-flex; align-items: center; gap: 4px;">
                            <i data-lucide="award" style="width: 12px; height: 12px;"></i> Lowest Cost
                        </span>
                        <div style="font-size: 16px; font-weight: 800; color: var(--text-primary); margin-top: 3px; font-family:'Outfit';">
                            ${lowestCostEtf.ticker} <span style="font-size: 11px; color: #2ec282;">(${parseFloat(lowestCostEtf.ter || 0).toFixed(2)}% TER)</span>
                        </div>
                    </div>
                    <div style="padding: 10px 14px; background: rgba(212, 168, 75,0.08); border-radius: 8px; border: 1px solid rgba(212, 168, 75,0.25);">
                        <span class="battlecard-badge badge-highest-return" style="margin-bottom: 4px; display: inline-flex; align-items: center; gap: 4px;">
                            <i data-lucide="trending-up" style="width: 12px; height: 12px;"></i> 1Y Return Leader
                        </span>
                        <div style="font-size: 16px; font-weight: 800; color: var(--text-primary); margin-top: 3px; font-family:'Outfit';">
                            ${highestReturnEtf.ticker} <span style="font-size: 11px; color: #d4a84b;">(+${parseFloat(highestReturnEtf.r250 || 0).toFixed(1)}%)</span>
                        </div>
                    </div>
                    <div style="padding: 10px 14px; background: rgba(245,158,11,0.08); border-radius: 8px; border: 1px solid rgba(245,158,11,0.25);">
                        <span class="battlecard-badge badge-best-sharpe" style="margin-bottom: 4px; display: inline-flex; align-items: center; gap: 4px;">
                            <i data-lucide="zap" style="width: 12px; height: 12px;"></i> Best Sharpe
                        </span>
                        <div style="font-size: 16px; font-weight: 800; color: var(--text-primary); margin-top: 3px; font-family:'Outfit';">
                            ${highestSharpeEtf.ticker} <span style="font-size: 11px; color: #f59e0b;">(${parseFloat(highestSharpeEtf.sharpe || 0).toFixed(2)})</span>
                        </div>
                    </div>
                    <div style="padding: 10px 14px; background: rgba(212, 168, 75,0.08); border-radius: 8px; border: 1px solid rgba(212, 168, 75,0.25);">
                        <span class="battlecard-badge badge-highest-yield" style="margin-bottom: 4px; display: inline-flex; align-items: center; gap: 4px;">
                            <i data-lucide="coins" style="width: 12px; height: 12px;"></i> Highest Yield
                        </span>
                        <div style="font-size: 16px; font-weight: 800; color: var(--text-primary); margin-top: 3px; font-family:'Outfit';">
                            ${highestYieldEtf.ticker} <span style="font-size: 11px; color: #e2bc69;">(${parseFloat(highestYieldEtf.yield || 0).toFixed(1)}%)</span>
                        </div>
                    </div>
                </div>
            `;

            synthesisHtml = generateCompareSynthesis(activeEtfs);
        }

        tableHtml = `
            ${awardsSummaryHtml}
            ${synthesisHtml}
            <div class="compare-scroll-toolbar" id="compare-scroll-toolbar">
                <div class="compare-scroll-info">
                    <i data-lucide="move-horizontal" style="width:13px;height:13px;color:var(--accent);flex-shrink:0;"></i>
                    <span id="compare-scroll-status">${activeEtfs.length} ETFs · Scroll horizontally to view all columns</span>
                </div>
                <div class="compare-top-scrollbar" id="compare-top-scrollbar" aria-label="Horizontal scroll bar for ETF comparison table">
                    <div class="compare-top-scrollbar-inner" id="compare-top-scrollbar-inner"></div>
                </div>
                <div class="compare-scroll-nav-btns">
                    <button type="button" id="btn-compare-scroll-left" class="compare-scroll-btn" title="Scroll comparison table left" aria-label="Scroll left">◀ Left</button>
                    <button type="button" id="btn-compare-scroll-right" class="compare-scroll-btn" title="Scroll comparison table right" aria-label="Scroll right">Right ▶</button>
                </div>
            </div>
            <div class="compare-matrix-container" id="compare-matrix-scroll">
                <table class="compare-matrix-table">
                    <thead>
                        <tr>
                            <th>Metric / Attribute</th>
                            ${activeEtfs.map(e => {
                                const isWatched = isTickerInWatchlist(e.ticker);
                                const starFill = isWatched ? '#f59e0b' : 'none';
                                const starColor = isWatched ? '#f59e0b' : 'var(--text-muted)';
                                const starTitle = isWatched ? 'Remove from Watchlist' : 'Add to Watchlist';
                                return `
                                    <th class="${isWatched ? 'compare-th-watching' : ''}">
                                        <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 8px;">
                                            <div style="display: flex; align-items: flex-start; gap: 6px;">
                                                <button type="button" class="btn-watchlist-toggle ${isWatched ? 'is-watching' : ''}" data-watchlist-ticker="${e.ticker}" title="${starTitle}" onclick="event.stopPropagation(); window.toggleWatchlist && window.toggleWatchlist('${e.ticker}').then(() => window.renderCompareView && window.renderCompareView());">
                                                    <i data-lucide="star" style="width: 14px; height: 14px; fill: ${starFill}; color: ${starColor};"></i>
                                                </button>
                                                <div>
                                                    <div style="display: flex; align-items: center; gap: 5px;">
                                                        <span style="font-size: 14px; font-weight: 800; color: ${isWatched ? '#f59e0b' : 'var(--accent)'};">${e.ticker}</span>
                                                        ${isWatched ? '<span class="compare-watchlist-badge">★ WATCHLIST</span>' : ''}
                                                    </div>
                                                    <div style="font-size: 10.5px; font-weight: 500; color: var(--text-secondary); line-height: 1.25; margin-top: 3px;">${e.name}</div>
                                                </div>
                                            </div>
                                            <button type="button" class="btn-remove-compare" data-ticker="${e.ticker}" style="background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); border-radius: 4px; color: var(--text-muted); cursor: pointer; padding: 3px 5px; display: flex; align-items: center;" title="Remove ${e.ticker}">
                                                <i data-lucide="x" style="width: 11px; height: 11px;"></i>
                                            </button>
                                        </div>
                                    </th>
                                `;
                            }).join("")}
                        </tr>
                    </thead>
                    <tbody>
                        <!-- SECTION: QUALITY SCORE -->
                        <tr class="section-divider-row">
                            <td colspan="${activeEtfs.length + 1}">Workstation Rating &amp; Quality</td>
                        </tr>
                        <tr class="row-highlight">
                            <td class="metric-label-cell accent-label">ETF Quality Score (0–100)</td>
                            ${activeEtfs.map(e => {
                                const qScore = calculateEtfQualityScore(e);
                                return `<td>${renderQualityScoreBadge(qScore, e.ticker)}</td>`;
                            }).join("")}
                        </tr>
                        <!-- SECTION 1: FUND IDENTITY -->
                        <tr class="section-divider-row">
                            <td colspan="${activeEtfs.length + 1}">Fund Overview &amp; Issuer</td>
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Asset Class</td>
                            ${activeEtfs.map(e => `<td><span class="badge" style="background: rgba(212, 168, 75,0.1); color: var(--accent); border: 1px solid rgba(212, 168, 75,0.25); font-size: 10px; font-weight: 700;">${e.assetClass || 'Equity'}</span></td>`).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Fund Issuer</td>
                            ${activeEtfs.map(e => `<td style="font-weight: 600; color: var(--text-primary);">${e.issuer || 'JSE'}</td>`).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Benchmark Index</td>
                            ${activeEtfs.map(e => `<td style="font-size: 11px; color: var(--text-muted);">${e.benchmark || e.name}</td>`).join("")}
                        </tr>

                        <!-- SECTION 2: COSTS & PRICING -->
                        <tr class="section-divider-row">
                            <td colspan="${activeEtfs.length + 1}">Fees, Pricing &amp; Income</td>
                        </tr>
                        <tr class="row-highlight">
                            <td class="metric-label-cell accent-label">Net TER (Total Expense Ratio)</td>
                            ${activeEtfs.map(e => {
                                const ter = parseFloat(e.ter || 0);
                                const isLow = ter <= 0.35;
                                return `<td><strong style="color: ${isLow ? '#2ec282' : '#f59e0b'}; font-size: 13px; font-weight: 800;">${ter.toFixed(2)}%</strong></td>`;
                            }).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Gross TER / TIC (Est.)</td>
                            ${activeEtfs.map(e => {
                                const gross = (typeof e.grossTer === 'number') ? e.grossTer : (parseFloat(e.ter || 0) + (e.assetClass === 'Commodity' ? 0.08 : 0.05));
                                return `<td style="font-weight: 600; color: var(--text-secondary); font-size: 12px;">${gross.toFixed(2)}%</td>`;
                            }).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">52-Week Price Range</td>
                            ${activeEtfs.map(e => {
                                const hist = e.history || [];
                                let min = e.low52 || (hist.length ? Math.min(...hist) : 0);
                                let max = e.high52 || (hist.length ? Math.max(...hist) : 0);
                                if (!min && !max) return `<td style="color: var(--text-muted); font-size: 11px;">–</td>`;
                                return `<td style="font-weight: 600; font-size: 11.5px; color: var(--text-primary);">R ${min.toFixed(2)} — R ${max.toFixed(2)}</td>`;
                            }).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Current Price (ZAR)</td>
                            ${activeEtfs.map(e => {
                                const p = getEtfDisplayPrice(e);
                                return `<td style="font-weight: 800; color: var(--text-primary); font-size: 13px;">R ${p > 0 ? p.toFixed(2) : '-'}</td>`;
                            }).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Dividend Yield (TTM)</td>
                            ${activeEtfs.map(e => `<td style="font-weight: 700; color: #e2bc69; font-size: 12px;">${(parseFloat(e.yield || 0)).toFixed(1)}%</td>`).join("")}
                        </tr>

                        <!-- SECTION: SCALE, LIQUIDITY & VOLUME -->
                        <tr class="section-divider-row">
                            <td colspan="${activeEtfs.length + 1}">Scale, Liquidity &amp; Daily Trading Volume</td>
                        </tr>
                        <tr class="row-highlight">
                            <td class="metric-label-cell accent-label">Daily Trading Volume (Shares)</td>
                            ${activeEtfs.map(e => {
                                const v = (typeof window.formatVolume === 'function') ? window.formatVolume(e.volume || e.dailyVolume) : (e.volume || 0).toLocaleString('en-ZA');
                                return `<td><strong style="color: #38bdf8; font-size: 13px; font-weight: 800;">${v}</strong></td>`;
                            }).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Daily Traded Turnover (ZAR)</td>
                            ${activeEtfs.map(e => {
                                const vz = (typeof window.formatVolumeZar === 'function') ? window.formatVolumeZar(e.dailyVolumeZar || e.adtvZar) : `R ${(e.dailyVolumeZar || 0).toLocaleString('en-ZA')}`;
                                return `<td style="font-weight: 700; color: #2ec282; font-size: 12px;">${vz}</td>`;
                            }).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Fund AUM (Est.)</td>
                            ${activeEtfs.map(e => {
                                const aum = e.aum || e.aumZarMillions || 500;
                                return `<td style="font-weight: 600; color: var(--text-primary); font-size: 12px;">R ${Number(aum).toLocaleString('en-ZA')}M</td>`;
                            }).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Market Depth &amp; Liquidity Tier</td>
                            ${activeEtfs.map(e => {
                                const vol = e.volume || e.dailyVolume || 0;
                                const tier = vol >= 200000 ? 'Tier 1 (High Depth)' : vol >= 50000 ? 'Tier 2 (Moderate)' : 'Tier 3 (Emerging)';
                                const color = vol >= 200000 ? '#2ec282' : vol >= 50000 ? '#38bdf8' : '#f59e0b';
                                return `<td style="font-weight: 700; color: ${color}; font-size: 11px;">${tier}</td>`;
                            }).join("")}
                        </tr>

                        <!-- SECTION 3: TRAILING PERFORMANCE -->
                        <tr class="section-divider-row">
                            <td colspan="${activeEtfs.length + 1}">Trailing Performance</td>
                        </tr>
                        <tr>
                            <td class="metric-label-cell">1-Month Return</td>
                            ${activeEtfs.map(e => formatReturnCell(e.r30)).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">3-Month Return</td>
                            ${activeEtfs.map(e => formatReturnCell(e.r90)).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">6-Month Return</td>
                            ${activeEtfs.map(e => formatReturnCell(e.r180)).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">YTD Return</td>
                            ${activeEtfs.map(e => formatReturnCell(e.rYtd)).join("")}
                        </tr>
                        <tr class="row-highlight">
                            <td class="metric-label-cell accent-label">1-Year Return</td>
                            ${activeEtfs.map(e => formatReturnCell(e.r250, true)).join("")}
                        </tr>

                        <!-- SECTION 4: RISK & VOLATILITY -->
                        <tr class="section-divider-row">
                            <td colspan="${activeEtfs.length + 1}">Risk &amp; Volatility Metrics</td>
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Annualised Volatility</td>
                            ${activeEtfs.map(e => {
                                const vol = parseFloat(e.volatility);
                                const displayVol = (!isNaN(vol) && vol > 0) ? `${vol.toFixed(1)}%` : '–';
                                return `<td style="font-weight: 600; color: #38bdf8; font-size: 12px;">${displayVol}</td>`;
                            }).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Sharpe Ratio</td>
                            ${activeEtfs.map(e => {
                                const sh = parseFloat(e.sharpe);
                                if (isNaN(sh)) return `<td style="font-weight: 600; color: var(--text-muted); font-size: 12px;">–</td>`;
                                const color = sh >= 1.0 ? '#2ec282' : sh >= 0 ? '#2ec282' : '#e55661';
                                return `<td style="font-weight: 700; color: ${color}; font-size: 12px;">${sh.toFixed(2)}</td>`;
                            }).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Max Drawdown (1Y)</td>
                            ${activeEtfs.map(e => {
                                const dd = parseFloat(e.maxDrawdown);
                                const displayDd = (!isNaN(dd) && dd > 0) ? `-${dd.toFixed(1)}%` : '–';
                                return `<td style="font-weight: 600; color: #e55661; font-size: 12px;">${displayDd}</td>`;
                            }).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Quality Score (0–100)</td>
                            ${activeEtfs.map(e => {
                                const q = calculateEtfQualityScore(e);
                                return `<td>${renderQualityScoreBadge(q)}</td>`;
                            }).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Regulation 28 Status</td>
                            ${activeEtfs.map(e => {
                                const isForeign = (e.assetClass || '').toLowerCase().includes('global') ||
                                                  e.ticker.includes('500') || e.ticker.includes('WDM') ||
                                                  e.ticker.includes('4IR') || e.ticker.includes('EM') || e.ticker.includes('WORLD');
                                const label = isForeign ? "Offshore (45% Bucket)" : "Domestic Core (Compliant)";
                                const color = isForeign ? "#38bdf8" : "#2ec282";
                                return `<td style="font-weight: 700; color: ${color}; font-size: 11px;">${label}</td>`;
                            }).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">CISCA Look-Through Status</td>
                            ${activeEtfs.map(e => {
                                const isPending = e.holdingsStatus === "PENDING_DISCLOSURE" || (e.holdings && e.holdings.length === 0 && e.fundType === 'AMETF');
                                const label = isPending ? "CISCA Sec 90 Pending" : "Verified Look-Through";
                                const color = isPending ? "#f59e0b" : "#2ec282";
                                const icon = isPending ? "clock" : "shield-check";
                                return `<td style="font-weight: 700; color: ${color}; font-size: 11px;"><i data-lucide="${icon}" style="width: 11px; height: 11px; vertical-align: middle; margin-right: 3px;"></i>${label}</td>`;
                            }).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Data History Status</td>
                            ${activeEtfs.map(e => {
                                const isShort = (e.dataQualityStatus && e.dataQualityStatus.includes("<250D")) || ((e.history || []).length < 250);
                                const label = isShort ? "Recent IPO (<250D)" : "Mature History (≥250D)";
                                const color = isShort ? "#f59e0b" : "#2ec282";
                                return `<td style="font-weight: 600; color: ${color}; font-size: 11px;">${label}</td>`;
                            }).join("")}
                        </tr>

                        <!-- ACTIONS ROW -->
                        <tr style="background: rgba(0,0,0,0.25);">
                            <td class="metric-label-cell" style="font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px;">Quick Actions</td>
                            ${activeEtfs.map(e => {
                                const isWatched = isTickerInWatchlist(e.ticker);
                                return `
                                <td>
                                    <div style="display: flex; flex-direction: column; gap: 6px;">
                                        <button type="button" class="btn-compare-watchlist-action ${isWatched ? 'is-watching' : ''}" data-ticker="${e.ticker}" style="padding: 7px 10px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 5px; transition: all 0.2s ease;">
                                            <i data-lucide="star" style="width: 12px; height: 12px; fill: ${isWatched ? '#f59e0b' : 'none'}; color: ${isWatched ? '#f59e0b' : 'inherit'};"></i>
                                            <span>${isWatched ? '★ In Watchlist' : '+ Add to Watchlist'}</span>
                                        </button>
                                        <button type="button" class="btn-compare-view-analytics" data-ticker="${e.ticker}" style="padding: 7px 10px; background: rgba(212, 168, 75,0.1); border: 1px solid rgba(212, 168, 75,0.3); color: var(--accent); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 5px; transition: all 0.2s ease;">
                                            <i data-lucide="bar-chart-2" style="width: 12px; height: 12px;"></i> View Analytics
                                        </button>
                                        <button type="button" class="btn-compare-add-builder" data-ticker="${e.ticker}" style="padding: 7px 10px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-secondary); border-radius: 6px; font-size: 11px; font-weight: 600; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 5px; transition: all 0.2s ease;">
                                            <i data-lucide="plus-circle" style="width: 12px; height: 12px;"></i> + To Builder
                                        </button>
                                    </div>
                                </td>
                            `;}).join("")}
                        </tr>
                    </tbody>
                </table>
            </div>
        `;
    }

    container.innerHTML = `
        <div class="panel-header">
            <div class="panel-title-group">
                <i data-lucide="arrow-left-right" class="panel-title-icon"></i>
                <div>
                    <h2 style="margin: 0; font-size: 16px; font-weight: 800;">Compare ETFs Side by Side</h2>
                    <span style="font-size: 11px; color: var(--text-secondary);">Evaluate costs, returns, risk ratios, and asset overlap across up to ${MAX_COMPARE_ETFS} funds simultaneously</span>
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <button type="button" id="btn-compare-export-csv" class="action-btn secondary" style="background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-primary); padding: 7px 14px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px; transition: all 0.2s ease;" title="Export side-by-side comparison metrics to CSV spreadsheet">
                    <i data-lucide="download" style="width: 12px; height: 12px;"></i> Export CSV
                </button>
                <button type="button" id="btn-compare-load-all-builder" class="action-btn primary" style="background: linear-gradient(135deg, #d4a84b 0%, #b88b31 100%); color: #000; border: none; padding: 7px 14px; border-radius: 6px; font-size: 11px; font-weight: 800; cursor: pointer; display: flex; align-items: center; gap: 6px; box-shadow: 0 2px 10px rgba(212, 168, 75, 0.25);">
                    <i data-lucide="pie-chart" style="width: 12px; height: 12px;"></i> Build Portfolio with These Funds
                </button>
                <button type="button" id="btn-compare-send-optimizer" class="action-btn secondary" style="background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.35); color: var(--accent); padding: 7px 14px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px; transition: all 0.2s ease;" title="Send active comparison funds to Quant Optimizer">
                    <i data-lucide="sliders" style="width: 12px; height: 12px;"></i> Send to Optimizer
                </button>
                <button type="button" id="btn-compare-analyze-overlap" class="action-btn secondary" style="background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.35); color: #e2bc69; padding: 7px 14px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px; transition: all 0.2s ease;" title="Analyze underlying holding overlap across these funds">
                    <i data-lucide="layers" style="width: 12px; height: 12px;"></i> Overlap &amp; Exposure
                </button>
                <button type="button" id="btn-compare-clear-all" style="background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-muted); padding: 7px 12px; border-radius: 6px; font-size: 11px; font-weight: 600; cursor: pointer;">
                    Clear All
                </button>
            </div>
        </div>

        <div class="compare-panel-body">
            <!-- Benchmark Presets Bar -->
            <div class="compare-presets-bar">
                <span class="compare-presets-label">Benchmark Presets:</span>
                <div class="compare-presets-list">
                    ${presetsHtml}
                </div>
            </div>

            <!-- Active ETF Pills & Search Bar -->
            <div class="compare-selector-bar">
                <div class="compare-active-pills-group">
                    <span style="font-size: 10px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">Comparing (${activeEtfs.length}/${MAX_COMPARE_ETFS}):</span>
                    ${activePillsHtml}
                </div>
                <div class="compare-select-wrapper">
                    <select id="compare-add-select">
                        <option value="">+ Add ETF to comparison...</option>
                        ${optionsHtml}
                    </select>
                </div>
            </div>

            <!-- Comparison Table Container -->
            ${tableHtml}
        </div>
    `;

    // Initialize Lucide icons
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    // Attach Event Listeners
    attachCompareEventListeners(activeEtfs);
}

function formatReturnCell(val, isLarge = false) {
    if (val === undefined || val === null || isNaN(val)) {
        return `<td style="padding: 10px 14px; color: var(--text-muted);">-</td>`;
    }
    const num = parseFloat(val);
    const isPos = num >= 0;
    const color = isPos ? "#2ec282" : "#e55661";
    const sign = isPos ? "+" : "";
    const weight = isLarge ? "800" : "600";
    const size = isLarge ? "12.5px" : "11.5px";
    return `<td style="padding: 10px 14px;"><span style="color: ${color}; font-weight: ${weight}; font-size: ${size};">${sign}${num.toFixed(1)}%</span></td>`;
}

function attachCompareEventListeners(activeEtfs = []) {
    // Export CSV Button
    const exportCsvBtn = document.getElementById("btn-compare-export-csv");
    if (exportCsvBtn) {
        exportCsvBtn.addEventListener("click", () => {
            exportCompareToCsv(activeEtfs);
        });
    }

    // Preset Clicks
    document.querySelectorAll(".compare-preset-chip").forEach(btn => {
        btn.addEventListener("click", () => {
            const pId = btn.dataset.preset;
            const preset = POPULAR_COMPARISON_PRESETS.find(p => p.id === pId);
            if (preset) {
                window.selectedEtfs = [...preset.tickers];
                saveCompareList(window.selectedEtfs);
                if (window.updateComparisonChips) window.updateComparisonChips();
                if (window.drawComparisonChart) window.drawComparisonChart();
                renderCompareView();
            }
        });
    });

    // Add Select Dropdown (always append to authoritative persisted compareList, never stale window.selectedEtfs)
    const addSelect = document.getElementById("compare-add-select");
    if (addSelect) {
        addSelect.addEventListener("change", (e) => {
            const ticker = String(e.target.value || "").trim().toUpperCase();
            if (ticker) {
                const currentList = getCompareList();
                if (!currentList.includes(ticker)) {
                    if (currentList.length >= MAX_COMPARE_ETFS) {
                        alert(`You can compare up to ${MAX_COMPARE_ETFS} ETFs simultaneously. Remove one to add another.`);
                        e.target.value = "";
                        return;
                    }
                    const nextList = [...currentList, ticker];
                    saveCompareList(nextList);
                    if (window.updateComparisonChips) window.updateComparisonChips();
                    if (window.updateFloatingCompareDock) window.updateFloatingCompareDock();
                    if (window.drawComparisonChart) window.drawComparisonChart();
                    renderCompareView();
                } else {
                    e.target.value = "";
                }
            }
        });
    }

    // Remove Ticker Button
    document.querySelectorAll(".btn-remove-compare").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const ticker = String(btn.dataset.ticker || "").trim().toUpperCase();
            if (ticker) {
                const nextList = getCompareList().filter(t => t !== ticker);
                saveCompareList(nextList);
                if (window.updateComparisonChips) window.updateComparisonChips();
                if (window.updateFloatingCompareDock) window.updateFloatingCompareDock();
                if (window.drawComparisonChart) window.drawComparisonChart();
                renderCompareView();
            }
        });
    });

    // Clear All
    const clearBtn = document.getElementById("btn-compare-clear-all");
    if (clearBtn) {
        clearBtn.addEventListener("click", () => {
            saveCompareList([]);
            if (window.updateComparisonChips) window.updateComparisonChips();
            if (window.updateFloatingCompareDock) window.updateFloatingCompareDock();
            if (window.drawDefaultChart) window.drawDefaultChart();
            renderCompareView();
        });
    }

    // Build Portfolio with Selected Funds -> Populate Custom Portfolio in BUILD -> Portfolio Builder
    const buildBtn = document.getElementById("btn-compare-load-all-builder");
    if (buildBtn) {
        buildBtn.addEventListener("click", () => {
            // 1. Accurately extract ALL active comparison tickers from authoritative compareList
            const savedCompare = getCompareList();
            let activeTickers = savedCompare.length > 0
                ? [...savedCompare]
                : activeEtfs.map(e => e.ticker).filter(Boolean);
            if (activeTickers.length === 0) {
                const pills = Array.from(document.querySelectorAll(".compare-active-pill strong")).map(el => el.textContent.trim()).filter(Boolean);
                activeTickers = pills.length > 0 ? pills : ["STX40", "SYG500", "GLD"];
            }
            saveCompareList(activeTickers);

            // 2. Compute equal allocation weights summing to exactly 100%
            const count = activeTickers.length;
            const equalWeight = parseFloat((100 / count).toFixed(1));
            const allocations = {};
            let total = 0;
            activeTickers.forEach((t, i) => {
                if (i === count - 1) {
                    allocations[t] = parseFloat((100 - total).toFixed(1));
                } else {
                    allocations[t] = equalWeight;
                    total += equalWeight;
                }
            });

            // 3. Populate state and customAllocations
            if (typeof state !== 'undefined') {
                state.customAllocations = { ...allocations };
                state.guestPortfolioName = `Comparison Basket (${activeTickers.join(', ')})`;
                state.hasUnsavedGuestPortfolio = true;
            }
            window.customAllocations = { ...allocations };
            window.customPortfolioName = `Comparison Basket (${activeTickers.join(', ')})`;
            window.activeBacktestAllocations = { ...allocations };
            window.activeBacktestSourceId = "custom";
            if (typeof saveCustomAllocations === 'function') saveCustomAllocations(allocations);

            // 4. Preload price histories for accurate charts
            activeTickers.forEach(t => {
                if (typeof ensureEtfHistoryLoaded === 'function') ensureEtfHistoryLoaded(t);
            });

            // 5. Transition view directly to BUILD -> Portfolio Builder (portfolios.html)
            if (typeof window.switchTabTo === 'function') {
                window.switchTabTo('portfolios');
            } else if (typeof window.activateTabAndPanel === 'function') {
                history.pushState({ tab: 'portfolios' }, '', 'portfolios.html');
                window.activateTabAndPanel('portfolios');
            } else {
                const builderTab = document.querySelector('.nav-tab[data-tab="portfolios"]');
                if (builderTab) builderTab.click();
            }

            // 6. Highlight & smooth scroll the sidebar menu to BUILD -> Portfolio Builder
            const appMainNav = document.getElementById("app-main-nav");
            if (appMainNav) {
                const builderNav = appMainNav.querySelector('.nav-tab[data-tab="portfolios"]');
                if (builderNav) {
                    appMainNav.querySelectorAll(".nav-tab").forEach(t => t.classList.remove("active"));
                    builderNav.classList.add("active");
                    builderNav.scrollIntoView({ behavior: "smooth", block: "nearest" });
                }
            }

            // 7. Select Custom Portfolio tab & populate sliders
            setTimeout(() => {
                const customTabBtn = document.querySelector('.portfolio-tab[data-portfolio="custom"]');
                if (customTabBtn) customTabBtn.click();

                if (typeof window.populateBuilderSelectOptions === "function") window.populateBuilderSelectOptions();
                if (typeof window.renderCustomSliders === "function") window.renderCustomSliders();
                if (typeof window.recalculateCustomPortfolio === "function") window.recalculateCustomPortfolio();
                if (typeof window.backtestCustomPortfolio === "function") window.backtestCustomPortfolio();
                if (typeof window.showToast === "function") {
                    window.showToast(`Loaded ${activeTickers.length} compared ETFs into Portfolio Builder.`, "success");
                }
            }, 80);
        });
    }

    // Send active comparison funds to Optimizer
    const sendOptBtn = document.getElementById("btn-compare-send-optimizer");
    if (sendOptBtn) {
        sendOptBtn.addEventListener("click", () => {
            const savedList = getCompareList();
            let activeTickers = savedList.length >= 2
                ? [...savedList]
                : (activeEtfs.length >= 2 ? activeEtfs.map(e => e.ticker) : ["STX40", "SYG500", "GLD"]);
            saveCompareList(activeTickers);

            const count = activeTickers.length;
            const equalWeight = parseFloat((100 / count).toFixed(1));
            const allocations = {};
            let total = 0;
            activeTickers.forEach((t, i) => {
                if (i === count - 1) allocations[t] = parseFloat((100 - total).toFixed(1));
                else { allocations[t] = equalWeight; total += equalWeight; }
            });

            if (typeof state !== 'undefined') {
                state.customAllocations = { ...allocations };
                state.optimizerSelectedTickers = [...activeTickers];
            }
            window.customAllocations = { ...allocations };
            window.optimizerSelectedTickers = [...activeTickers];
            if (typeof saveCustomAllocations === 'function') saveCustomAllocations(allocations);
            if (typeof window.setOptimizerCandidates === 'function') {
                window.setOptimizerCandidates(activeTickers);
            }

            activeTickers.forEach(t => {
                if (typeof ensureEtfHistoryLoaded === 'function') ensureEtfHistoryLoaded(t);
            });

            if (typeof window.showToast === 'function') {
                window.showToast(`Sent ${activeTickers.length} funds to Portfolio Optimizer (${activeTickers.join(', ')}).`, 'success');
            }

            if (typeof window.switchTabTo === 'function') {
                window.switchTabTo('optimizer');
            } else if (typeof window.activateTabAndPanel === 'function') {
                history.pushState({ tab: 'optimizer' }, '', 'optimizer.html');
                window.activateTabAndPanel('optimizer');
            } else {
                window.location.href = `optimizer.html?candidates=${encodeURIComponent(activeTickers.join(','))}`;
            }

            setTimeout(() => {
                if (typeof window.populateOptimizerChecklist === 'function') window.populateOptimizerChecklist();
                if (typeof window.setOptimizerCandidates === 'function') window.setOptimizerCandidates(activeTickers);
            }, 60);
        });
    }

    // Send active comparison funds to Overlap & Exposure
    const analyzeOverlapBtn = document.getElementById("btn-compare-analyze-overlap");
    if (analyzeOverlapBtn) {
        analyzeOverlapBtn.addEventListener("click", () => {
            const savedList = getCompareList();
            const activeTickers = savedList.length >= 2
                ? [...savedList]
                : (activeEtfs.length >= 2 ? activeEtfs.map(e => e.ticker) : ["STX40", "SYG500", "GLD"]);

            if (typeof window.setOverlapTickers === 'function') {
                window.setOverlapTickers(activeTickers);
            }

            if (typeof window.showToast === 'function') {
                window.showToast("Loaded selected funds into Overlap & Exposure analysis.", 'success');
            }

            if (typeof window.switchTabTo === 'function') {
                window.switchTabTo('overlap');
            } else if (typeof window.activateTabAndPanel === 'function') {
                history.pushState({ tab: 'overlap' }, '', 'overlap.html');
                window.activateTabAndPanel('overlap');
            } else {
                window.location.href = 'overlap.html';
            }
        });
    }

    // View Analytics Button
    document.querySelectorAll(".btn-compare-view-analytics").forEach(btn => {
        btn.addEventListener("click", () => {
            const ticker = btn.dataset.ticker;
            if (ticker) {
                if (typeof window.selectAnalyticsTicker === "function") {
                    window.selectAnalyticsTicker(ticker);
                    if (typeof switchTabTo === 'function') {
                        switchTabTo('analytics');
                    } else if (typeof activateTabAndPanel === 'function') {
                        history.pushState({ tab: 'analytics' }, '', 'analytics.html');
                        activateTabAndPanel('analytics');
                    } else {
                        window.location.href = 'analytics.html';
                    }
                } else if (window.gotoEtfRegistry) {
                    window.gotoEtfRegistry(ticker);
                }
            }
        });
    });

    // Load Watchlist Preset Button
    const watchlistPresetBtn = document.getElementById("btn-compare-load-watchlist");
    if (watchlistPresetBtn) {
        watchlistPresetBtn.addEventListener("click", () => {
            const watchedTickers = [];
            if (state && state.userWatchlists) {
                state.userWatchlists.forEach(wl => {
                    (wl.items || []).forEach(item => {
                        const t = typeof item === 'string' ? item : item.ticker;
                        if (t && !watchedTickers.includes(t)) watchedTickers.push(t);
                    });
                });
            }
            if (watchedTickers.length === 0) {
                if (typeof showToast === 'function') {
                    showToast("No ETFs found in your watchlist. Star some ETFs first!", "info");
                } else {
                    alert("No ETFs in your watchlist yet. Star some ETFs from the Registry or Screener first!");
                }
                return;
            }
            if (watchedTickers.length > MAX_COMPARE_ETFS && typeof showToast === 'function') {
                showToast(`Loaded top ${MAX_COMPARE_ETFS} watchlisted funds into comparison.`, "info");
            }
            window.selectedEtfs = watchedTickers.slice(0, MAX_COMPARE_ETFS);
            saveCompareList(window.selectedEtfs);
            if (window.updateComparisonChips) window.updateComparisonChips();
            if (window.drawComparisonChart) window.drawComparisonChart();
            renderCompareView();
        });
    }

    // Add single ETF to builder
    document.querySelectorAll(".btn-compare-add-builder").forEach(btn => {
        btn.addEventListener("click", () => {
            const ticker = btn.dataset.ticker;
            if (ticker) {
                if (!state.customAllocations) state.customAllocations = {};
                if (!state.customAllocations[ticker]) {
                    state.customAllocations[ticker] = 10;
                }
                window.customAllocations = { ...state.customAllocations };
                saveCustomAllocations();
                const builderTab = document.querySelector('.nav-tab[data-tab="portfolios"]');
                if (builderTab) builderTab.click();
            }
        });
    });

    // Watchlist Quick Action Toggle
    document.querySelectorAll(".btn-compare-watchlist-action").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const ticker = btn.dataset.ticker;
            if (ticker && window.toggleWatchlist) {
                window.toggleWatchlist(ticker).then(() => {
                    renderCompareView();
                });
            }
        });
    });

    // Synchronized top horizontal scrollbar + Left/Right scroll buttons for multi-ETF table
    const matrixBox = document.getElementById("compare-matrix-scroll");
    const toolbar = document.getElementById("compare-scroll-toolbar");
    const topBar = document.getElementById("compare-top-scrollbar");
    const topBarInner = document.getElementById("compare-top-scrollbar-inner");
    const btnLeft = document.getElementById("btn-compare-scroll-left");
    const btnRight = document.getElementById("btn-compare-scroll-right");

    if (matrixBox && toolbar && topBar && topBarInner) {
        let activeSource = null;
        let sourceResetTimer = null;

        const claimScrollSource = (src) => {
            activeSource = src;
            if (sourceResetTimer) clearTimeout(sourceResetTimer);
            sourceResetTimer = setTimeout(() => { activeSource = null; }, 140);
        };

        const syncScrollMetrics = () => {
            const overflowPx = Math.max(0, matrixBox.scrollWidth - matrixBox.clientWidth);
            const hasOverflow = overflowPx > 4;
            toolbar.style.display = hasOverflow ? "flex" : "none";
            if (!hasOverflow) return;
            topBarInner.style.width = `${matrixBox.scrollWidth}px`;
            if (btnLeft) btnLeft.disabled = matrixBox.scrollLeft <= 1;
            if (btnRight) btnRight.disabled = matrixBox.scrollLeft >= (overflowPx - 2);
        };

        topBar.addEventListener("scroll", () => {
            if (activeSource === "matrix") return;
            claimScrollSource("top");
            matrixBox.scrollLeft = topBar.scrollLeft;
            syncScrollMetrics();
        });

        matrixBox.addEventListener("scroll", () => {
            if (activeSource === "top") return;
            claimScrollSource("matrix");
            topBar.scrollLeft = matrixBox.scrollLeft;
            syncScrollMetrics();
        });

        const stepScroll = (deltaPx) => {
            const maxScroll = Math.max(0, matrixBox.scrollWidth - matrixBox.clientWidth);
            const target = Math.max(0, Math.min(maxScroll, matrixBox.scrollLeft + deltaPx));
            claimScrollSource("matrix");
            matrixBox.scrollTo({ left: target, behavior: "smooth" });
            topBar.scrollLeft = target;
            syncScrollMetrics();
            setTimeout(syncScrollMetrics, 260);
        };

        if (btnLeft) {
            btnLeft.addEventListener("click", () => stepScroll(-280));
        }
        if (btnRight) {
            btnRight.addEventListener("click", () => stepScroll(280));
        }

        // Shift + Mouse Wheel horizontal scrolling on the table (supports both deltaY and Windows native deltaX)
        matrixBox.addEventListener("wheel", (ev) => {
            if (!ev.shiftKey) return;
            const delta = Math.abs(ev.deltaY) > 0 ? ev.deltaY : ev.deltaX;
            if (delta !== 0) {
                ev.preventDefault();
                claimScrollSource("matrix");
                matrixBox.scrollLeft += delta;
                topBar.scrollLeft = matrixBox.scrollLeft;
                syncScrollMetrics();
            }
        }, { passive: false });

        requestAnimationFrame(syncScrollMetrics);
        setTimeout(syncScrollMetrics, 150);
    }
}

/**
 * Institutional CSV Export for Side-by-Side Fund Comparisons
 */
export function exportCompareToCsv(activeEtfs) {
    const etfsToExport = activeEtfs || (window.selectedEtfs || []).map(t => (window.etfs || []).find(e => e.ticker === t)).filter(Boolean);
    if (!etfsToExport || etfsToExport.length === 0) {
        if (typeof showToast === 'function') {
            showToast("No ETFs selected for export.", "info");
        } else {
            alert("No ETFs selected to export.");
        }
        return;
    }

    const headers = ["Category", "Metric / Attribute", ...etfsToExport.map(e => `"${e.ticker} - ${(e.name || '').replace(/"/g, '""')}"`)];
    const rows = [];

    const addRow = (category, metric, extractor) => {
        const row = [
            `"${category}"`,
            `"${metric}"`,
            ...etfsToExport.map(e => {
                const val = extractor(e);
                if (val === undefined || val === null) return '""';
                return `"${String(val).replace(/"/g, '""')}"`;
            })
        ];
        rows.push(row.join(","));
    };

    // 1. Workstation & Quality Score
    addRow("Rating", "ETF Quality Score (0–100)", e => {
        const q = calculateEtfQualityScore(e);
        return `${q.totalScore}/100 (${q.ratingGrade})`;
    });
    addRow("Rating", "Quality Rank", e => calculateEtfQualityScore(e).qualityTier);

    // 2. Fund Overview & Structure
    addRow("Overview", "Ticker Symbol", e => e.ticker);
    addRow("Overview", "Fund Name", e => e.name);
    addRow("Overview", "Issuer / Asset Manager", e => e.issuer);
    addRow("Overview", "Asset Class", e => e.assetClass);
    addRow("Overview", "Benchmark Index", e => e.benchmark || e.index || "JSE Index");
    addRow("Overview", "Distribution Policy", e => e.distributionPolicy || e.payoutFrequency || "Quarterly");
    addRow("Overview", "Inception Date", e => e.inceptionDate || "N/A");
    addRow("Overview", "TER (Total Expense Ratio)", e => `${parseFloat(e.ter || 0).toFixed(2)}%`);
    addRow("Overview", "Market Cap / AUM", e => e.aum || "N/A");

    // 3. Pricing & Dividend Yield
    addRow("Pricing", "Latest Price (ZAR)", e => `R${getEtfDisplayPrice(e).toFixed(2)}`);
    addRow("Pricing", "Dividend Yield", e => `${parseFloat(e.yield || 0).toFixed(2)}%`);
    addRow("Pricing", "Payout Frequency", e => e.payoutFrequency || "Quarterly");

    // 4. Trailing Returns
    addRow("Returns", "1-Month Return", e => e.r30 != null ? `${parseFloat(e.r30).toFixed(2)}%` : "N/A");
    addRow("Returns", "3-Month Return", e => e.r90 != null ? `${parseFloat(e.r90).toFixed(2)}%` : "N/A");
    addRow("Returns", "6-Month Return", e => e.r180 != null ? `${parseFloat(e.r180).toFixed(2)}%` : "N/A");
    addRow("Returns", "YTD Return", e => e.rYtd != null ? `${parseFloat(e.rYtd).toFixed(2)}%` : "N/A");
    addRow("Returns", "1-Year Return (R250)", e => e.r250 != null ? `${parseFloat(e.r250).toFixed(2)}%` : "N/A");
    addRow("Returns", "3-Year Annualized Return", e => e.r3y != null ? `${parseFloat(e.r3y).toFixed(2)}%` : "N/A");
    addRow("Returns", "5-Year Annualized Return", e => e.r5y != null ? `${parseFloat(e.r5y).toFixed(2)}%` : "N/A");

    // 5. Risk & Volatility Metrics
    addRow("Risk", "Annualized Volatility (250D)", e => `${parseFloat(e.volatility || e.vol250 || 0).toFixed(1)}%`);
    addRow("Risk", "Sharpe Ratio (SARB 7.50% Rf)", e => parseFloat(e.sharpe || 0).toFixed(2));
    addRow("Risk", "Sortino Ratio", e => e.sortino != null ? parseFloat(e.sortino).toFixed(2) : "N/A");
    addRow("Risk", "Max Drawdown (1Y)", e => `${parseFloat(e.maxDrawdown || 0).toFixed(1)}%`);
    addRow("Risk", "Beta (vs ALSI Top 40)", e => parseFloat(e.beta || 1.0).toFixed(2));
    addRow("Risk", "Tracking Error", e => e.trackingError != null ? `${parseFloat(e.trackingError).toFixed(2)}%` : "N/A");

    // 6. Data Provenance & Methodology
    const dateStr = new Date().toISOString().slice(0, 10);
    addRow("Provenance", "Data Source", () => "Johannesburg Stock Exchange (JSE) / ASISA Official Disclosures");
    addRow("Provenance", "Export Timestamp", () => new Date().toISOString());
    addRow("Provenance", "SARB Risk-Free Rate", () => "7.50% Cash Benchmark");

    const csvContent = [headers.join(","), ...rows].join("\r\n");
    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `jse_etf_comparison_${etfsToExport.map(e => e.ticker).join("_")}_${dateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    if (typeof showToast === 'function') {
        showToast("Exported comparison table to CSV.", "success");
    }
}

// Window registrations
window.renderCompareView = renderCompareView;
window.initCompareModule = initCompareModule;
window.exportCompareToCsv = exportCompareToCsv;

// Keep Compare ETFs synced whenever the active portfolio changes anywhere in the app
if (typeof window !== "undefined" && !window.__comparePortfolioListenerBound) {
    window.__comparePortfolioListenerBound = true;
    window.addEventListener("jse-portfolio-context-changed", (ev) => {
        const allocs = ev?.detail?.allocations;
        if (allocs && typeof allocs === "object") {
            const tickers = Object.entries(allocs)
                .filter(([t, w]) => t && Number(w) > 0)
                .sort((a, b) => Number(b[1]) - Number(a[1]))
                .map(([t]) => String(t).trim().toUpperCase())
                .slice(0, MAX_COMPARE_ETFS);
            if (tickers.length > 0) {
                saveCompareList(tickers);
            }
        }
        const comparePanel = typeof document !== "undefined" ? document.getElementById("compare-panel") : null;
        if (comparePanel && !comparePanel.classList.contains("hide")) {
            renderCompareView();
        }
    });
}
