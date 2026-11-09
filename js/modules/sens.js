/**
 * js/modules/sens.js
 * SENS news wire feed filter & Gemini AI insights module.
 */

import { state } from "../core/state.js";
import { renderTop10Report } from "./top10Report.js";
if (typeof window !== "undefined") {
    window.state = state;
}

// ─── SENS & ALERTS ENGINE STATE ──────────────────────────────────────
const ALERTS_STORAGE_KEY = "jse_user_alerts_store";
const SENS_READ_KEY = "jse_sens_read_store";

let activeAlertFilter = "all"; // "all" | "sens" | "dividends" | "price" | "portfolio"
let activeSensScope = "portfolio"; // "portfolio" | "all"
let activeSensCategory = "all"; // "all" | "material" | "distribution" | "corporate" | "results"
let searchSensQuery = "";

// Initialize default sample alerts if none stored
function getStoredAlerts() {
    try {
        const raw = localStorage.getItem(ALERTS_STORAGE_KEY);
        if (raw) return JSON.parse(raw);
    } catch (e) {}
    const defaultAlerts = [
        {
            id: "alt_1",
            type: "price",
            ticker: "STX40",
            condition: "above",
            threshold: 82.50,
            status: "active",
            created: "2026-08-15",
            triggeredAt: null,
            message: "STX40 price target reached: above R 82.50"
        },
        {
            id: "alt_2",
            type: "price",
            ticker: "SYG500",
            condition: "below",
            threshold: 92.00,
            status: "active",
            created: "2026-08-18",
            triggeredAt: null,
            message: "SYG500 dip alert: falls below R 92.00"
        },
        {
            id: "alt_3",
            type: "sens",
            ticker: "STXDIV",
            condition: "distribution",
            threshold: null,
            status: "triggered",
            created: "2026-08-20",
            triggeredAt: "2026-08-21T08:30:00",
            message: "STXDIV Final Distribution Declaration: 240c/share"
        },
        {
            id: "alt_4",
            type: "portfolio",
            ticker: "PORTFOLIO",
            condition: "drawdown",
            threshold: 10,
            status: "active",
            created: "2026-08-10",
            triggeredAt: null,
            message: "Portfolio Max Drawdown threshold alert (>10%)"
        }
    ];
    saveStoredAlerts(defaultAlerts);
    return defaultAlerts;
}

function saveStoredAlerts(alerts) {
    try {
        localStorage.setItem(ALERTS_STORAGE_KEY, JSON.stringify(alerts));
    } catch (e) {}
}

function getReadSensIds() {
    try {
        const raw = localStorage.getItem(SENS_READ_KEY);
        if (raw) return JSON.parse(raw);
    } catch (e) {}
    return [];
}

function markSensAsRead(sensId) {
    const ids = getReadSensIds();
    if (!ids.includes(sensId)) {
        ids.push(sensId);
        try { localStorage.setItem(SENS_READ_KEY, JSON.stringify(ids)); } catch (e) {}
    }
    updateSensAlertsBadge();
}

function updateSensAlertsBadge() {
    const badge = document.getElementById("sens-alerts-badge");
    if (!badge) return;
    const alerts = getStoredAlerts();
    const activeUnreadCount = alerts.filter(a => a.status === "triggered").length + 1; // plus latest unread SENS
    if (activeUnreadCount > 0) {
        badge.textContent = activeUnreadCount;
        badge.style.display = "inline-block";
    } else {
        badge.style.display = "none";
    }
}

if (typeof window !== "undefined") {
    window.renderSensFeedPanel = renderSensFeedPanel;
    window.renderSensAlertsView = renderSensFeedPanel;
    window.generateAiPortfolioRationale = generateAiPortfolioRationale;
    window.renderUsdZar12mChart = renderUsdZar12mChart;
    window.renderTop10Report = renderTop10Report;
    window.updateSensAlertsBadge = updateSensAlertsBadge;
    window.initSensFeedModule = initSensFeedModule;
    window.switchMacroBenchmarkMode = switchMacroBenchmarkMode;
    window.switchMacroCurrency = switchMacroCurrency;
}

if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => {
            initSensFeedModule();
            updateSensAlertsBadge();
        });
    } else {
        initSensFeedModule();
        updateSensAlertsBadge();
    }
}

function initSensFeedModule() {
    const keyInput = document.getElementById("sens-feed-gemini-key");
    const saveBtn = document.getElementById("sens-feed-gemini-key-save-btn");
    const refreshAiBtn = document.getElementById("btn-refresh-sens-ai");

    if (keyInput) {
        const stored = localStorage.getItem("gemini_api_key");
        if (stored) keyInput.value = stored;
    }

    if (saveBtn && keyInput) {
        saveBtn.addEventListener("click", () => {
            const key = keyInput.value.trim();
            if (key) {
                localStorage.setItem("gemini_api_key", key);
                alert("Gemini API key saved successfully.");
                if (typeof window.handleGeminiKeyChange === "function") {
                    window.handleGeminiKeyChange(key);
                }
            } else {
                localStorage.removeItem("gemini_api_key");
                alert("Gemini API key cleared.");
                if (typeof window.handleGeminiKeyChange === "function") {
                    window.handleGeminiKeyChange("");
                }
            }
            renderSensFeedPanel();
        });
    }

    if (refreshAiBtn) {
        refreshAiBtn.addEventListener("click", () => {
            generateAiPortfolioRationale(true);
        });
    }

    if (window.initSensOverlapReport) {
        window.initSensOverlapReport();
    }

    // Render Macro Hub chart & stats automatically on module init
    try {
        renderUsdZar12mChart();
    } catch (mErr) {
        console.warn("[macro-init] Initial chart render notice:", mErr);
    }

    // Bind rendering functions to window so app.js and backtester.js can call them
    window.renderSensFeedPanel = renderSensFeedPanel;
    window.renderSensAlertsView = renderSensFeedPanel;
    window.generateAiPortfolioRationale = generateAiPortfolioRationale;
    window.renderUsdZar12mChart = renderUsdZar12mChart;
    window.renderTop10Report = renderTop10Report;
    window.updateSensAlertsBadge = updateSensAlertsBadge;
}


/**
 * Exports JSE SENS disclosures and sentiment tracking to standard RFC 4180 CSV
 */
function exportSensFeedCsv(stories, scope = "portfolio", portfolioName = "Active Portfolio") {
    const list = stories || window.activeLastSensStories || [];
    if (!list || list.length === 0) {
        alert("No SENS announcements available to export.");
        return;
    }
    const lines = [];
    const dateStr = new Date().toISOString().split("T")[0];
    lines.push(`"JSE ETF ANALYZER - SENS REGULATORY DISCLOSURES & ALERTS REPORT"`);
    lines.push(`"Export Date","${dateStr}"`);
    lines.push(`"Monitoring Scope","${(scope || 'portfolio').toUpperCase()}"`);
    lines.push(`"Associated Portfolio","${portfolioName || 'Active Portfolio'}"`);
    lines.push(`"Disclosures Count","${list.length}"`);
    lines.push("");

    lines.push(`"Date / Time","Ticker","Company / Fund Name","Category","Headline","AI Sentiment","Price Sensitive","Distribution Payout (cents)","Summary","Moneyweb Source URL"`);

    list.forEach(s => {
        const timeStr = s.dateTime || (s.timestamp ? new Date(s.timestamp).toISOString().replace("T", " ").substring(0, 19) : dateStr);
        const ticker = s.companyTicker || s.ticker || "-";
        const name = s.companyName || ticker;
        const cat = s.category || s.headlineType || "General Notice";
        const headline = (s.headline || "").replace(/"/g, '""');
        const sentiment = s.sentiment || "Neutral";
        const isPriceSens = s.isPriceSensitive ? "YES" : "NO";
        const divAmt = (s.dividend && s.dividend.amountCents) ? s.dividend.amountCents : "-";
        const summary = (s.summary || s.content || "").replace(/"/g, '""').replace(/\r?\n|\r/g, " ");
        const url = s.url || `https://www.moneyweb.co.za/tools-and-data/moneyweb-sens/?ticker=${ticker}`;

        lines.push(`"${timeStr}","${ticker}","${name.replace(/"/g, '""')}","${cat}","${headline}","${sentiment}","${isPriceSens}","${divAmt}","${summary}","${url}"`);
    });

    const csvContent = lines.join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const filename = `jse_sens_disclosures_${dateStr}.csv`;
    link.setAttribute("href", url);
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}
window.exportSensFeedCsv = exportSensFeedCsv;

async function renderSensFeedPanel() {
    if (typeof window !== "undefined" && typeof window.initSensIntelligence === "function") {
        try { window.initSensIntelligence("sens-intelligence-root"); } catch (e) { console.warn("[sens-intelligence-init]", e); }
    }
    let tickers = [];
    let portfolioName = "Custom Portfolio";
    let allocationsText = "";

    // Deep linking: parse query parameters (?ticker=... | ?scope=... | ?category=...)
    if (typeof window !== "undefined" && window.location.search) {
        const urlParams = new URLSearchParams(window.location.search);
        const qTicker = urlParams.get("ticker");
        if (qTicker) {
            const cleanT = qTicker.trim().toUpperCase();
            if (!tickers.includes(cleanT)) tickers.push(cleanT);
        }
        const qScope = urlParams.get("scope");
        if (qScope && (qScope.toLowerCase() === "all" || qScope.toLowerCase() === "portfolio")) {
            activeSensScope = qScope.toLowerCase();
        }
        const qCat = urlParams.get("category");
        if (qCat) {
            activeSensCategory = qCat.toLowerCase();
        }
    }

    if (state.activePortfolioId === "custom") {
        tickers = Object.keys(state.customAllocations || {});
        portfolioName = "Custom Builder Portfolio";
        allocationsText = Object.entries(state.customAllocations || {})
            .map(([t, w]) => `${t} (${w}%)`)
            .join(", ");
    } else {
        const portfolio = state.portfolios.find(p => p.id === state.activePortfolioId);
        if (portfolio) {
            tickers = Object.keys(portfolio.allocations || {});
            portfolioName = portfolio.name;
            allocationsText = Object.entries(portfolio.allocations || {})
                .map(([t, w]) => `${t} (${w}%)`)
                .join(", ");
        }
    }

    // Also include tracked watchlist tickers in SENS monitoring feed
    if (state.userWatchlists) {
        state.userWatchlists.forEach(w => {
            (w.items || []).forEach(item => {
                const t = (item.ticker || item);
                if (t && !tickers.includes(t)) {
                    tickers.push(t);
                }
            });
        });
    }

    // Ensure SENS Institutional Action Bar exists in the panel header
    let sensActionBar = document.getElementById("sens-action-bar-container");
    if (!sensActionBar) {
        const header = document.querySelector("#sens-feed-panel .panel-header") || document.querySelector(".sens-feed-panel .panel-header");
        if (header) {
            sensActionBar = document.createElement("div");
            sensActionBar.id = "sens-action-bar-container";
            sensActionBar.style.cssText = "display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 10px; width: 100%; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.06);";
            sensActionBar.innerHTML = `
                <button type="button" class="action-btn" id="btn-sens-scope-toggle" style="background: rgba(0, 242, 254, 0.1); border: 1px solid rgba(0, 242, 254, 0.3); color: var(--accent); font-size: 11px; font-weight: 700; padding: 6px 12px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Toggle between Portfolio Disclosures and All JSE SENS Notices">
                    <i data-lucide="filter" style="width: 12px; height: 12px;"></i> Scope: <span id="sens-scope-label">${activeSensScope === 'all' ? 'All JSE Notices' : 'My Portfolio Disclosures'}</span>
                </button>
                <button type="button" class="action-btn" id="btn-sens-goto-tracker" style="background: rgba(168, 85, 247, 0.12); border: 1px solid rgba(168, 85, 247, 0.35); color: #c084fc; font-size: 11px; font-weight: 700; padding: 6px 12px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Jump to Portfolio Tracker">
                    <i data-lucide="wallet" style="width: 12px; height: 12px;"></i> Portfolio Tracker
                </button>
                <button type="button" class="action-btn" id="btn-sens-goto-builder" style="background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.35); color: #f59e0b; font-size: 11px; font-weight: 700; padding: 6px 12px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Jump to Portfolio Builder">
                    <i data-lucide="layers" style="width: 12px; height: 12px;"></i> Portfolio Builder
                </button>
                <button type="button" class="action-btn" id="btn-sens-export-csv" style="background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.35); color: #34d399; font-size: 11px; font-weight: 700; padding: 6px 12px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Export JSE SENS disclosures and sentiment tracking as RFC 4180 CSV">
                    <i data-lucide="download" style="width: 12px; height: 12px;"></i> Export SENS CSV
                </button>
            `;
            header.appendChild(sensActionBar);
            if (window.lucide) window.lucide.createIcons();

            const scopeBtn = document.getElementById("btn-sens-scope-toggle");
            if (scopeBtn) {
                scopeBtn.addEventListener("click", () => {
                    activeSensScope = (activeSensScope === "portfolio") ? "all" : "portfolio";
                    const lbl = document.getElementById("sens-scope-label");
                    if (lbl) lbl.textContent = activeSensScope === 'all' ? 'All JSE Notices' : 'My Portfolio Disclosures';
                    renderSensFeedPanel();
                });
            }
            const trackerBtn = document.getElementById("btn-sens-goto-tracker");
            if (trackerBtn) {
                trackerBtn.addEventListener("click", () => {
                    if (window.switchTabTo) window.switchTabTo("tracker");
                    else window.location.href = "tracker.html";
                });
            }
            const builderBtn = document.getElementById("btn-sens-goto-builder");
            if (builderBtn) {
                builderBtn.addEventListener("click", () => {
                    if (window.switchTabTo) window.switchTabTo("portfolios", "?tab=custom");
                    else window.location.href = "portfolios.html?tab=custom";
                });
            }
            const exportBtn = document.getElementById("btn-sens-export-csv");
            if (exportBtn) {
                exportBtn.addEventListener("click", () => {
                    exportSensFeedCsv(window.activeLastSensStories, activeSensScope, portfolioName);
                });
            }
        }
    }

    const listContainer = document.getElementById("sens-wire-list");
    const countBadge = document.getElementById("sens-wire-count");
    const refreshAiBtn = document.getElementById("btn-refresh-sens-ai");

    if (!listContainer) return;

    if (tickers.length === 0 && activeSensScope !== "all") {
        activeSensScope = "all";
    }

    // Show loading state in wire
    listContainer.innerHTML = `
        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 40px; color: var(--text-muted);">
            <div class="sankey-spinner" style="margin-bottom: 8px;"></div>
            <span style="font-size: 11px;">Fetching JSE SENS news feed...</span>
        </div>
    `;

    try {
        const response = await fetch("/api/sens-data");
        if (!response.ok) throw new Error("Failed to load local SENS data feed.");
        const stories = await response.json();

        // Filter stories matching portfolio tickers if any match
        let displayStories = [];
        let isFilteredByPortfolio = (activeSensScope !== "all");

        if (isFilteredByPortfolio && tickers.length > 0) {
            displayStories = stories.filter(s => tickers.includes(s.companyTicker));
        }

        if (displayStories.length === 0 || activeSensScope === "all") {
            displayStories = [...stories];
            isFilteredByPortfolio = false;
        }

        // Sort stories chronologically (most recent first)
        displayStories.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

        window.activeLastSensStories = displayStories;

        if (countBadge) {
            countBadge.textContent = isFilteredByPortfolio 
                ? `${displayStories.length} portfolio disclosures` 
                : `${displayStories.length} live JSE SENS notices`;
        }

        if (displayStories.length === 0) {
            listContainer.innerHTML = `
                <div style="text-align: center; color: var(--text-muted); padding: 30px;">
                    <i data-lucide="info" style="width: 24px; height: 24px; color: var(--text-muted); margin-bottom: 8px;"></i>
                    <p style="font-size: 12px; margin: 0;">No JSE SENS announcements available.</p>
                </div>
            `;
            document.getElementById("sens-ai-summarizer-box").innerHTML = `
                <span style="color: var(--text-muted);">No SENS notice available to summarize.</span>
            `;
            if (window.lucide) lucide.createIcons();
        } else {
            listContainer.innerHTML = "";
            displayStories.forEach(story => {
                const card = document.createElement("div");
                card.className = "sens-story-card";
                card.style.cssText = "padding: 12px; cursor: pointer; border: 1px solid var(--border-color); border-radius: var(--radius-sm); transition: var(--transition); background: rgba(255,255,255,0.01);";
                
                card.addEventListener("mouseenter", () => {
                    card.style.background = "rgba(255,255,255,0.03)";
                    card.style.borderColor = "var(--accent)";
                });
                card.addEventListener("mouseleave", () => {
                    if (!card.classList.contains("selected-story")) {
                        card.style.background = "rgba(255,255,255,0.01)";
                        card.style.borderColor = "var(--border-color)";
                    }
                });

                const sentimentColor = story.sentiment === "Positive" ? "#10b981" : (story.sentiment === "Negative" ? "#ef4444" : "#94a3b8");
                const sentimentBg = story.sentiment === "Positive" ? "rgba(16, 185, 129, 0.12)" : (story.sentiment === "Negative" ? "rgba(239, 68, 68, 0.12)" : "rgba(148, 163, 184, 0.12)");
                const sentimentBorder = story.sentiment === "Positive" ? "rgba(16, 185, 129, 0.25)" : (story.sentiment === "Negative" ? "rgba(239, 68, 68, 0.25)" : "rgba(148, 163, 184, 0.25)");
                
                const moneywebUrl = story.url || (story.companyTicker ? `https://www.moneyweb.co.za/tools-and-data/moneyweb-sens/?ticker=${story.companyTicker}` : `https://www.moneyweb.co.za/tools-and-data/moneyweb-sens/`);

                const bodyContent = story.content || story.summary || "";
                const formattedBody = bodyContent
                    .replace(/\n\n/g, '<br><br>')
                    .replace(/\n/g, '<br>');

                const divScheduleHtml = story.dividend ? `
                    <div style="margin-top: 10px; padding: 8px 12px; background: rgba(59, 130, 246, 0.08); border: 1px solid rgba(59, 130, 246, 0.22); border-radius: 6px; font-size: 11px; color: #60a5fa; display: flex; gap: 14px; flex-wrap: wrap; align-items: center;">
                        <div><strong>Payout:</strong> R ${(parseFloat(story.dividend.amountCents)/100).toFixed(2)}</div>
                        <div><strong>LDT:</strong> ${story.dividend.ldt}</div>
                        <div><strong>Ex-Date:</strong> ${story.dividend.exDate}</div>
                        <div><strong>Payment:</strong> ${story.dividend.paymentDate}</div>
                    </div>
                ` : '';
                
                const previewSnippet = story.summary || (bodyContent.length > 120 ? bodyContent.substring(0, 120) + "..." : bodyContent);

                card.innerHTML = `
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px; gap: 8px;">
                        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                            <span class="etf-ticker-cell" style="font-size: 10px; padding: 2px 8px;">${story.companyTicker}</span>
                            <span style="font-size: 10px; font-weight: 700; color: var(--text-muted);">${story.sourceName || "JSE SENS"}</span>
                        </div>
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <span class="risk-badge" style="background: ${sentimentBg}; color: ${sentimentColor}; border: 1px solid ${sentimentBorder}; font-size: 9px; padding: 2px 8px;">${story.sentiment || "Neutral"}</span>
                            <span style="font-size: 10px; color: var(--text-muted); white-space: nowrap;">${story.date}</span>
                        </div>
                    </div>
                    <h4 style="font-size: 13px; font-weight: 700; color: var(--text-primary); margin: 0 0 6px 0; line-height: 1.4;">${story.title}</h4>
                    
                    <div class="sens-card-preview" style="font-size: 11px; color: var(--text-secondary); line-height: 1.4;">
                        ${previewSnippet}
                    </div>

                    <div class="sens-card-details">
                        <div class="sens-body-text" style="font-size: 11px; color: var(--text-secondary); line-height: 1.5; background: rgba(0,0,0,0.18); padding: 10px 12px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.05); margin-top: 6px; max-height: 280px; overflow-y: auto; scrollbar-width: thin;">
                            ${formattedBody}
                        </div>
                        ${divScheduleHtml}
                        <div style="margin-top: 10px;">
                            <a href="${moneywebUrl}" target="_blank" rel="noopener noreferrer" class="moneyweb-link-btn" onclick="event.stopPropagation();">
                                <span>Read Full Notice on Moneyweb</span>
                                <i data-lucide="external-link" style="width: 12px; height: 12px;"></i>
                            </a>
                        </div>
                    </div>

                    <div class="sens-expand-toggle">
                        <span class="toggle-text">Click to Expand Notice &amp; Details</span>
                        <i data-lucide="chevron-down" class="expand-chevron" style="width: 14px; height: 14px; transition: transform 0.2s ease;"></i>
                    </div>
                `;

                card.addEventListener("click", () => {
                    const isExpanded = card.classList.contains("expanded");

                    document.querySelectorAll(".sens-story-card").forEach(c => {
                        c.classList.remove("expanded", "selected-story");
                        const toggleTxt = c.querySelector(".toggle-text");
                        if (toggleTxt) toggleTxt.textContent = "Click to Expand Notice & Details";
                    });

                    if (!isExpanded) {
                        card.classList.add("expanded", "selected-story");
                        const toggleTxt = card.querySelector(".toggle-text");
                        if (toggleTxt) toggleTxt.textContent = "Collapse Notice";
                        summarizeNotice(story);
                    }

                    if (window.lucide) lucide.createIcons();
                });

                listContainer.appendChild(card);
            });
            if (window.lucide) lucide.createIcons();
        }
    } catch (err) {
        console.error("SENS Wire Render Error:", err);
        listContainer.innerHTML = `
            <div style="text-align: center; color: var(--text-muted); padding: 30px;">
                <i data-lucide="alert-triangle" style="width: 24px; height: 24px; color: #ef4444; margin-bottom: 8px;"></i>
                <p style="font-size: 12px; margin: 0;">Error loading SENS feed: ${err.message}</p>
            </div>
        `;
        if (window.lucide) lucide.createIcons();
    }

    // Render USD/ZAR & SA CPI 12-Month Performance Chart & KPI Metrics
    renderUsdZar12mChart();

    // Render portfolio strategic rationale & monthly performance matrix
    generateAiPortfolioRationale(false);

    if (typeof window !== 'undefined' && window.getFilteredSortedEtfs && window.renderMonthlyReturnsMatrix) {
        window.renderMonthlyReturnsMatrix(window.getFilteredSortedEtfs());
    }
}

let usdZarChartInstance = null;
let currentMacroMode = "JSE40";
let currentMacroTimeframe = "3Y";

export const MACRO_BENCHMARK_CONFIG = {
    // ── The 10 Core Market Overview Benchmarks ────────────
    "ALSI": { btnId: "btn-macro-alsi", name: "FTSE/JSE All Share (ALSI)", icon: "trending-up" },
    "JSE40": { btnId: "btn-macro-top40", name: "FTSE/JSE Top 40", icon: "trending-up" },
    "MIDCAP": { btnId: "btn-macro-midcap", name: "FTSE/JSE Mid Cap", icon: "bar-chart-2" },
    "SMALLCAP": { btnId: "btn-macro-smallcap", name: "FTSE/JSE Small Cap", icon: "pie-chart" },
    "PROPERTY": { btnId: "btn-macro-property", name: "SA Property Index (SAPY)", icon: "building-2" },
    "GOLD": { btnId: "btn-macro-gold", name: "Gold Bullion (1oz ZAR / USD)", icon: "coins" },
    "USDZAR": { btnId: "btn-macro-usdzar", name: "US Dollar / Rand", icon: "dollar-sign" },
    "EURZAR": { btnId: "btn-macro-eurzar", name: "Euro / Rand", icon: "euro" },
    "GLOBALEQ": { btnId: "btn-macro-global-eq", name: "Global Equity (MSCI:WLD)", icon: "globe" },
    "GLOBALBOND": { btnId: "btn-macro-global-bond", name: "SA Sovereign Bonds (STXGVI)", icon: "shield" },
    // ── Additional Global Macro Views ─────────────────────
    "NASDAQ": { btnId: "btn-macro-nasdaq", name: "NASDAQ Composite", icon: "cpu" },
    "DOW": { btnId: "btn-macro-dow", name: "Dow Jones Industrial", icon: "bar-chart-2" },
    "EURUSD": { btnId: "btn-macro-eurusd", name: "EUR / USD Cross", icon: "circle-dollar-sign" },
    "GBPZAR": { btnId: "btn-macro-gbpzar", name: "GBP / ZAR Cross", icon: "wallet" },
    "SILVER": { btnId: "btn-macro-silver", name: "Silver Spot (XAG/USD)", icon: "gem" },
    "SACPI": { btnId: "btn-macro-sacpi", name: "SA CPI Inflation Rate", icon: "percent" }
};

export function switchMacroCurrency(curr) {
    if (typeof state !== "undefined") state.currencyMode = curr;
    if (window.state) window.state.currencyMode = curr;
    
    // Sync navbar buttons
    const navZarBtn = document.getElementById("btn-currency-zar");
    const navUsdBtn = document.getElementById("btn-currency-usd");
    if (curr === "USD") {
        navUsdBtn?.classList.add("active");
        if (navUsdBtn) { navUsdBtn.style.background = "var(--accent)"; navUsdBtn.style.color = "#000"; }
        navZarBtn?.classList.remove("active");
        if (navZarBtn) { navZarBtn.style.background = "transparent"; navZarBtn.style.color = "var(--text-muted)"; }
    } else {
        navZarBtn?.classList.add("active");
        if (navZarBtn) { navZarBtn.style.background = "var(--accent)"; navZarBtn.style.color = "#000"; }
        navUsdBtn?.classList.remove("active");
        if (navUsdBtn) { navUsdBtn.style.background = "transparent"; navUsdBtn.style.color = "var(--text-muted)"; }
    }
    const headerCurrencyVal = document.getElementById("header-base-currency");
    if (headerCurrencyVal) headerCurrencyVal.textContent = curr === "USD" ? "USD ($)" : "ZAR (R)";

    // Sync macro card currency buttons
    const mZar = document.getElementById("btn-macro-curr-zar");
    const mUsd = document.getElementById("btn-macro-curr-usd");
    if (mZar && mUsd) {
        if (curr === "USD") {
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

    renderUsdZar12mChart();
    if (typeof window.renderCurrenciesMarketIntelligence === "function") {
        window.renderCurrenciesMarketIntelligence();
    }
}
if (typeof window !== "undefined") {
    window.switchMacroCurrency = switchMacroCurrency;
}

function initMacroCardToggle() {
    const allBtns = Array.from(document.querySelectorAll(".macro-toggle-btn"));
    if (allBtns.length === 0) return;

    const btn1y = document.getElementById("btn-macro-1y");
    const btn3y = document.getElementById("btn-macro-3y");
    const mZar = document.getElementById("btn-macro-curr-zar");
    const mUsd = document.getElementById("btn-macro-curr-usd");

    if (mZar && mUsd && !mZar.dataset.listenerAttached) {
        mZar.dataset.listenerAttached = "true";
        mUsd.dataset.listenerAttached = "true";
        mZar.addEventListener("click", () => switchMacroCurrency("ZAR"));
        mUsd.addEventListener("click", () => switchMacroCurrency("USD"));
    }

    const isCurrentUsd = (typeof state !== "undefined" && state.currencyMode === "USD");
    if (mZar && mUsd) {
        if (isCurrentUsd) {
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

    allBtns.forEach(btn => {
        if (!btn.dataset.listenerAttached) {
            btn.dataset.listenerAttached = "true";
            btn.addEventListener("click", () => {
                let mode = btn.dataset.macroMode;
                if (!mode) {
                    for (const [m, cfg] of Object.entries(MACRO_BENCHMARK_CONFIG)) {
                        if (cfg.btnId === btn.id) {
                            mode = m;
                            break;
                        }
                    }
                }
                if (mode) {
                    switchMacroBenchmarkMode(mode);
                }
            });
        }
    });

    if (btn1y && btn3y && !btn1y.dataset.listenerAttached) {
        btn1y.dataset.listenerAttached = "true";
        btn3y.dataset.listenerAttached = "true";

        btn1y.addEventListener("click", () => {
            currentMacroTimeframe = "1Y";
            btn1y.style.background = "var(--accent)";
            btn1y.style.color = "#000";
            btn1y.classList.add("active");
            btn3y.style.background = "transparent";
            btn3y.style.color = "var(--text-muted)";
            btn3y.classList.remove("active");
            renderUsdZar12mChart();
        });

        btn3y.addEventListener("click", () => {
            currentMacroTimeframe = "3Y";
            btn3y.style.background = "var(--accent)";
            btn3y.style.color = "#000";
            btn3y.classList.add("active");
            btn1y.style.background = "transparent";
            btn1y.style.color = "var(--text-muted)";
            btn1y.classList.remove("active");
            renderUsdZar12mChart();
        });
    }
}

function switchMacroBenchmarkMode(mode) {
    if (!mode) return;
    const cleanMode = String(mode).trim().toUpperCase();
    currentMacroMode = cleanMode;
    window.currentMacroMode = cleanMode;

    const reverseMap = {
        "JSE40": "top40",
        "ALSI": "alsi",
        "MIDCAP": "midcap",
        "SMALLCAP": "smallcap",
        "PROPERTY": "property",
        "GOLD": "gold",
        "USDZAR": "usdzar",
        "EURZAR": "eurzar",
        "GLOBALEQ": "global-eq",
        "GLOBALBOND": "global-bond",
        "NASDAQ": "nasdaq",
        "DOW": "dow",
        "EURUSD": "eurusd",
        "GBPZAR": "gbpzar",
        "SILVER": "silver",
        "SACPI": "sacpi"
    };
    const activeIndexId = reverseMap[cleanMode] || cleanMode.toLowerCase();
    window.activeCommandIndexId = activeIndexId;
    if (typeof state !== "undefined" && state) {
        state.activeCommandIndexId = activeIndexId;
    }

    const cfg = MACRO_BENCHMARK_CONFIG[cleanMode];
    const targetId = cfg ? cfg.btnId : null;

    const allBtns = Array.from(document.querySelectorAll(".macro-toggle-btn"));
    allBtns.forEach(btn => {
        const matches = (targetId && btn.id === targetId) || (btn.dataset.macroMode === cleanMode);
        if (matches) {
            btn.style.background = "rgba(0, 242, 254, 0.12)";
            btn.style.color = "var(--accent)";
            btn.style.borderColor = "rgba(0, 242, 254, 0.3)";
            btn.classList.add("active");
        } else {
            btn.style.background = "rgba(255, 255, 255, 0.02)";
            btn.style.color = "var(--text-muted)";
            btn.style.borderColor = "rgba(255, 255, 255, 0.08)";
            btn.classList.remove("active");
        }
    });

    // Synchronize top Market Overview cards active border/pill
    const overviewGrid = document.getElementById("currencies-market-overview-container") || document.getElementById("cmd-market-overview-container");
    if (overviewGrid && typeof window.renderMarketOverviewGridHtml === "function") {
        overviewGrid.innerHTML = window.renderMarketOverviewGridHtml();
        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    }

    // Re-render Macro & Currency Chart (1Y / 3Y)
    renderUsdZar12mChart();

    // Re-render hero performance chart if present
    if (document.getElementById("performanceChart") && typeof window.drawComparisonChart === "function") {
        window.drawComparisonChart();
    }
}
if (typeof window !== "undefined") {
    window.switchMacroBenchmarkMode = switchMacroBenchmarkMode;
    window.MACRO_BENCHMARK_CONFIG = MACRO_BENCHMARK_CONFIG;
}

async function renderUsdZar12mChart() {
    const canvas = document.getElementById("usdzar-12m-chart");
    if (!canvas) return;

    initMacroCardToggle();

    const titleEl = document.getElementById("macro-card-title");
    const subtitleEl = document.getElementById("macro-card-subtitle");

    const spotBadge = document.getElementById("usdzar-spot-badge");
    const changeBadge = document.getElementById("usdzar-change-badge");
    const trendBadge = document.getElementById("usdzar-trend-badge");

    const statSpot = document.getElementById("usdzar-stat-spot");
    const statDiff = document.getElementById("usdzar-stat-diff");
    const statPct = document.getElementById("usdzar-stat-pct");
    const statDirection = document.getElementById("usdzar-stat-direction");

    const labelSpot = statSpot ? statSpot.previousElementSibling : null;
    const labelDiff = document.getElementById("macro-label-diff") || (statDiff ? statDiff.previousElementSibling : null);
    const labelPct = document.getElementById("macro-label-pct") || (statPct ? statPct.previousElementSibling : null);
    const labelDirection = statDirection ? statDirection.previousElementSibling : null;

    const macroIcon = document.getElementById("macro-card-icon");
    if (macroIcon) {
        try {
            if (currentMacroMode === "JSE40" || currentMacroMode === "ALSI") {
                macroIcon.setAttribute("data-lucide", "trending-up");
                macroIcon.setAttribute("class", "lucide lucide-trending-up");
                macroIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-trending-up"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>`;
            } else if (currentMacroMode === "MIDCAP" || currentMacroMode === "DOW") {
                macroIcon.setAttribute("data-lucide", "bar-chart-2");
                macroIcon.setAttribute("class", "lucide lucide-bar-chart-2");
                macroIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-bar-chart-2"><line x1="18" x2="18" y1="20" y2="10"/><line x1="12" x2="12" y1="20" y2="4"/><line x1="6" x2="6" y1="20" y2="14"/></svg>`;
            } else if (currentMacroMode === "SMALLCAP") {
                macroIcon.setAttribute("data-lucide", "pie-chart");
                macroIcon.setAttribute("class", "lucide lucide-pie-chart");
                macroIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-pie-chart"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>`;
            } else if (currentMacroMode === "PROPERTY") {
                macroIcon.setAttribute("data-lucide", "building-2");
                macroIcon.setAttribute("class", "lucide lucide-building-2");
                macroIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-building-2"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/></svg>`;
            } else if (currentMacroMode === "GLOBALEQ" || currentMacroMode === "MSCIWORLD") {
                macroIcon.setAttribute("data-lucide", "globe");
                macroIcon.setAttribute("class", "lucide lucide-globe");
                macroIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-globe"><circle cx="12" cy="12" r="10"/><line x1="2" x2="22" y1="12" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>`;
            } else if (currentMacroMode === "GLOBALBOND") {
                macroIcon.setAttribute("data-lucide", "shield");
                macroIcon.setAttribute("class", "lucide lucide-shield");
                macroIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-shield"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`;
            } else if (currentMacroMode === "NASDAQ") {
                macroIcon.setAttribute("data-lucide", "cpu");
                macroIcon.setAttribute("class", "lucide lucide-cpu");
                macroIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-cpu"><rect width="16" height="16" x="4" y="4" rx="2"/><rect width="6" height="6" x="9" y="9"/><path d="M15 2v2"/><path d="M15 20v2"/><path d="M2 15h2"/><path d="M2 9h2"/><path d="M20 15h2"/><path d="M20 9h2"/><path d="M9 2v2"/><path d="M9 20v2"/></svg>`;
            } else if (currentMacroMode === "EURZAR") {
                macroIcon.setAttribute("data-lucide", "euro");
                macroIcon.setAttribute("class", "lucide lucide-euro");
                macroIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-euro"><path d="M4 10h12"/><path d="M4 14h9"/><path d="M19 6a7.7 7.7 0 0 0-5.2-2A7.9 7.9 0 0 0 6 12a7.9 7.9 0 0 0 7.8 8 7.7 7.7 0 0 0 5.2-2"/></svg>`;
            } else if (currentMacroMode === "EURUSD") {
                macroIcon.setAttribute("data-lucide", "circle-dollar-sign");
                macroIcon.setAttribute("class", "lucide lucide-circle-dollar-sign");
                macroIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-circle-dollar-sign"><circle cx="12" cy="12" r="10"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 18V6"/></svg>`;
            } else if (currentMacroMode === "GBPZAR") {
                macroIcon.setAttribute("data-lucide", "wallet");
                macroIcon.setAttribute("class", "lucide lucide-wallet");
                macroIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-wallet"><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/></svg>`;
            } else if (currentMacroMode === "USDZAR") {
                macroIcon.setAttribute("data-lucide", "dollar-sign");
                macroIcon.setAttribute("class", "lucide lucide-dollar-sign");
                macroIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-dollar-sign"><line x1="12" x2="12" y1="2" y2="22"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>`;
            } else if (currentMacroMode === "GOLD") {
                macroIcon.setAttribute("data-lucide", "coins");
                macroIcon.setAttribute("class", "lucide lucide-coins");
                macroIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-coins"><circle cx="8" cy="8" r="6"/><path d="M18 8a6 6 0 0 1-6 6"/><path d="M9 14.5A6 6 0 0 0 15 20"/><path d="M15 6a6 6 0 0 1 6 6"/></svg>`;
            } else if (currentMacroMode === "SILVER") {
                macroIcon.setAttribute("data-lucide", "gem");
                macroIcon.setAttribute("class", "lucide lucide-gem");
                macroIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-gem"><path d="M6 3h12l4 6-10 12L2 9z"/><path d="M11 3 8 9l3 12 3-12-3-6z"/><path d="M2 9h20"/></svg>`;
            } else if (currentMacroMode === "SACPI") {
                macroIcon.setAttribute("data-lucide", "percent");
                macroIcon.setAttribute("class", "lucide lucide-percent");
                macroIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-percent"><line x1="19" x2="5" y1="5" y2="19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/></svg>`;
            }
            if (window.lucide && typeof window.lucide.createIcons === "function") {
                window.lucide.createIcons();
            }
        } catch (iconErr) {
            console.warn("[macro-card] Icon update warning:", iconErr);
        }
    }

    const isEquityOrIndex = ["JSE40", "ALSI", "MIDCAP", "SMALLCAP", "PROPERTY", "GLOBALBOND", "GLOBALEQ", "MSCIWORLD", "NASDAQ", "DOW"].includes(currentMacroMode);
    if (isEquityOrIndex) {
        let indexName = "JSE TOP 40 INDEX";
        let indexSub = "Benchmark Index of 40 largest JSE equities (^J200.JO) — Market Daily Data";
        let sourceBadge = "Market Feed";
        let fallbackIndexId = "top40";

        if (currentMacroMode === "ALSI") {
            indexName = "FTSE/JSE ALL SHARE INDEX (ALSI)";
            indexSub = "Benchmark of all listed ordinary shares on the Johannesburg Stock Exchange (^J203.JO)";
            sourceBadge = "JSE Official EOD";
            fallbackIndexId = "alsi";
        } else if (currentMacroMode === "MIDCAP") {
            indexName = "FTSE/JSE MID CAP INDEX";
            indexSub = "Medium capitalization companies listed on the JSE (^J201.JO)";
            sourceBadge = "JSE Official EOD";
            fallbackIndexId = "midcap";
        } else if (currentMacroMode === "SMALLCAP") {
            indexName = "FTSE/JSE SMALL CAP INDEX";
            indexSub = "Small capitalization companies listed on the JSE (^J202.JO)";
            sourceBadge = "JSE Official EOD";
            fallbackIndexId = "smallcap";
        } else if (currentMacroMode === "PROPERTY") {
            indexName = "SA PROPERTY INDEX (SAPY)";
            indexSub = "Top South African Real Estate Investment Trusts & listed property (^J253.JO)";
            sourceBadge = "JSE Official EOD";
            fallbackIndexId = "property";
        } else if (currentMacroMode === "GLOBALEQ" || currentMacroMode === "MSCIWORLD") {
            indexName = "MSCI WORLD / GLOBAL EQUITY (ZAR)";
            indexSub = "Global developed markets large & mid-cap benchmark (tracked via SYG500 / STXWDM)";
            sourceBadge = "MSCI / S&P Index";
            fallbackIndexId = "global-eq";
        } else if (currentMacroMode === "GLOBALBOND") {
            indexName = "SA SOVEREIGN BONDS BENCHMARK";
            indexSub = "South African Government Sovereign Bond Index (^STXGVI)";
            sourceBadge = "JSE Debt Board";
            fallbackIndexId = "global-bond";
        } else if (currentMacroMode === "NASDAQ") {
            indexName = "NASDAQ COMPOSITE INDEX";
            indexSub = "Global tech & growth benchmark index of 3,000+ equities (^IXIC) — Yahoo Finance Daily Data";
            sourceBadge = "Yahoo Finance";
            fallbackIndexId = "global-eq";
        } else if (currentMacroMode === "DOW") {
            indexName = "DOW JONES INDUSTRIAL AVERAGE";
            indexSub = "30 major blue-chip US industrial enterprise equities (^DJI) — Yahoo Finance Daily Data";
            sourceBadge = "Yahoo Finance";
            fallbackIndexId = null;
        }

        const tfLabel = currentMacroTimeframe === "3Y" ? "3-YEAR DAILY" : "12-MONTH DAILY";
        if (titleEl) titleEl.textContent = `${indexName} ${tfLabel} PERFORMANCE`;
        if (subtitleEl) subtitleEl.textContent = indexSub;

        if (labelDiff) labelDiff.textContent = currentMacroTimeframe === "3Y" ? "3-Year Change (pts)" : "12-Month Change (pts)";
        if (labelPct) labelPct.textContent = currentMacroTimeframe === "3Y" ? "3-Year Return (%)" : "12-Month Return (%)";

        let indexData = null;
        try {
            const res = await fetch(`/api/index-data?index=${currentMacroMode}`);
            if (res.ok) indexData = await res.json();
        } catch (e) {
            console.warn(`[macro-chart] Could not fetch /api/index-data?index=${currentMacroMode}:`, e);
        }

        let rawHistory = (indexData && currentMacroTimeframe === "3Y" && indexData.history3y && indexData.history3y.length > 0)
            ? indexData.history3y
            : ((indexData && indexData.history12m && indexData.history12m.length > 0) ? indexData.history12m : []);

        if (rawHistory.length === 0 && typeof window !== "undefined" && typeof window.getIndexHistorySeries === "function" && fallbackIndexId) {
            const seriesObj = window.getIndexHistorySeries(fallbackIndexId, currentMacroTimeframe === "3Y" ? 750 : 250);
            if (seriesObj && Array.isArray(seriesObj.rawCurve) && seriesObj.rawCurve.length > 0) {
                const len = seriesObj.rawCurve.length;
                rawHistory = seriesObj.rawCurve.map((val, idx) => {
                    const d = new Date();
                    d.setDate(d.getDate() - (len - 1 - idx) * 1.4);
                    return { date: d.toISOString().split('T')[0], rate: val };
                });
            }
        }

        const history = rawHistory.length > 0 ? rawHistory : Array(250).fill(null).map((_, idx) => {
            const d = new Date();
            d.setDate(d.getDate() - (250 - 1 - idx) * 1.4);
            return { date: d.toISOString().split('T')[0], rate: 10000 + idx * 10 };
        });

        const labels = history.map(item => {
            if (!item.date) return "";
            const parts = item.date.split("-");
            if (parts.length < 3) return item.date;
            const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            const day = parseInt(parts[2], 10);
            const monthIdx = parseInt(parts[1], 10) - 1;
            const yr = parts[0].slice(2);
            return currentMacroTimeframe === "3Y" 
                ? `${monthNames[monthIdx] || parts[1]} '${yr}`
                : `${day} ${monthNames[monthIdx] || parts[1]} '${yr}`;
        });

        const dataPoints = history.map(item => item.rate);
        const latestRate = (indexData && indexData.rate) ? parseFloat(indexData.rate) : dataPoints[dataPoints.length - 1];
        if (dataPoints.length > 0) dataPoints[dataPoints.length - 1] = latestRate;

        const startRate = dataPoints[0];
        const diffVal = latestRate - startRate;
        const pctChange = ((latestRate - startRate) / startRate) * 100;

        const isGain = diffVal >= 0;
        const trendText = isGain ? "Bullish Gain ▲" : "Market Correction ▼";
        const trendColor = isGain ? "#34d399" : "#f87171";
        const trendBg = isGain ? "rgba(52, 211, 153, 0.12)" : "rgba(248, 113, 113, 0.12)";
        const trendBorder = isGain ? "rgba(52, 211, 153, 0.3)" : "rgba(248, 113, 113, 0.3)";

        const diffSign = diffVal >= 0 ? "+" : "";
        const pctSign = pctChange >= 0 ? "+" : "";
        const isOffshore = ["NASDAQ", "DOW"].includes(currentMacroMode);
        const currTag = isOffshore ? " (USD)" : " (ZAR)";

        if (spotBadge) spotBadge.textContent = `Level: ${latestRate.toLocaleString('en-US', {maximumFractionDigits: 2})} pts${currTag}`;
        if (changeBadge) {
            changeBadge.textContent = `${diffSign}${diffVal.toLocaleString('en-US', {maximumFractionDigits: 2})} (${pctSign}${pctChange.toFixed(2)}%)`;
            changeBadge.style.color = trendColor;
            changeBadge.style.background = trendBg;
            changeBadge.style.border = `1px solid ${trendBorder}`;
        }
        if (trendBadge) {
            trendBadge.textContent = `${sourceBadge} • ${trendText}`;
            trendBadge.style.color = trendColor;
            trendBadge.style.background = trendBg;
            trendBadge.style.border = `1px solid ${trendBorder}`;
        }

        if (statSpot) statSpot.textContent = `${latestRate.toLocaleString('en-US', {maximumFractionDigits: 2})} pts${currTag}`;
        if (statDiff) {
            statDiff.textContent = `${diffSign}${diffVal.toLocaleString('en-US', {maximumFractionDigits: 2})} pts`;
            statDiff.style.color = trendColor;
        }
        if (statPct) {
            statPct.textContent = `${pctSign}${pctChange.toFixed(2)}%`;
            statPct.style.color = trendColor;
        }
        if (statDirection) {
            statDirection.textContent = trendText;
            statDirection.style.color = trendColor;
        }

        if (typeof Chart === "undefined") return;
        if (usdZarChartInstance) usdZarChartInstance.destroy();

        const ctx = canvas.getContext("2d");
        const gradient = ctx.createLinearGradient(0, 0, 0, 220);
        gradient.addColorStop(0, isGain ? "rgba(0, 242, 254, 0.28)" : "rgba(248, 113, 113, 0.28)");
        gradient.addColorStop(1, "rgba(0, 0, 0, 0)");

        const minRate = Math.min(...dataPoints);
        const maxRate = Math.max(...dataPoints);
        const padding = (maxRate - minRate) * 0.08 || 10;
        const yMin = Math.floor(minRate - padding);
        const yMax = Math.ceil(maxRate + padding);

        usdZarChartInstance = new Chart(ctx, {
            type: "line",
            data: {
                labels: labels,
                datasets: [{
                    label: `${indexName} (${sourceBadge})`,
                    data: dataPoints,
                    borderColor: isGain ? "#00f2fe" : "#f87171",
                    backgroundColor: gradient,
                    borderWidth: 1.8,
                    fill: true,
                    tension: 0.12,
                    spanGaps: true,
                    pointRadius: 0,
                    pointHoverRadius: 5,
                    pointHitRadius: 10,
                    pointBackgroundColor: isGain ? "#00f2fe" : "#f87171",
                    pointBorderColor: "#0f172a",
                    pointBorderWidth: 2
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        mode: "index",
                        intersect: false,
                        backgroundColor: "rgba(15, 23, 42, 0.92)",
                        titleColor: "#94a3b8",
                        bodyColor: "#00f2fe",
                        borderColor: "rgba(0, 242, 254, 0.3)",
                        borderWidth: 1,
                        padding: 10,
                        callbacks: {
                            label: function(context) {
                                const val = context.parsed.y;
                                const diffFromStart = val - startRate;
                                const pctFromStart = ((val - startRate) / startRate) * 100;
                                const sign = diffFromStart >= 0 ? "+" : "";
                                return ` ${indexName}: ${val.toLocaleString('en-US', {maximumFractionDigits:2})} pts (${sign}${diffFromStart.toLocaleString('en-US', {maximumFractionDigits:2})} | ${sign}${pctFromStart.toFixed(2)}%)`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { color: "rgba(255, 255, 255, 0.04)" },
                        ticks: { color: "#94a3b8", font: { size: 10 }, autoSkip: true, maxTicksLimit: 14 }
                    },
                    y: {
                        min: yMin,
                        max: yMax,
                        grid: { color: "rgba(255, 255, 255, 0.06)" },
                        ticks: {
                            color: "#94a3b8",
                            font: { size: 10 },
                            callback: function(value) { return value.toLocaleString('en-US', {maximumFractionDigits:0}); }
                        }
                    }
                }
            }
        });
        return;
    }

    if (currentMacroMode === "EURUSD") {
        const is3y = (currentMacroTimeframe === "3Y");
        const tfLabel = is3y ? "3-YEAR DAILY" : "12-MONTH DAILY";
        if (titleEl) titleEl.textContent = `EUR/USD ${tfLabel} EXCHANGE RATE PERFORMANCE`;
        if (subtitleEl) subtitleEl.textContent = "Euro per US Dollar (EUR/USD) — Global FX Benchmark / ECB Reference Fix";

        if (labelSpot) labelSpot.textContent = "Current Spot Rate ($)";
        if (labelDiff) labelDiff.textContent = is3y ? "3-Year Daily Change ($)" : "12-Month Daily Change ($)";
        if (labelPct) labelPct.textContent = is3y ? "3-Year Daily Change (%)" : "12-Month Daily Change (%)";
        if (labelDirection) labelDirection.textContent = is3y ? "3Y Euro Movement" : "12M Euro Movement";

        let fxData = null;
        try {
            const res = await fetch('/api/exchange-rate?currency=EURUSD');
            if (res.ok) fxData = await res.json();
        } catch (e) {
            console.warn("[macro-chart] Could not fetch /api/exchange-rate?currency=EURUSD:", e);
        }

        const history = (fxData && is3y && fxData.history3y && fxData.history3y.length > 0)
            ? fxData.history3y
            : ((fxData && fxData.history12m && fxData.history12m.length > 0)
                ? fxData.history12m
                : [
                { date: "2025-10-02", rate: 1.0860 },
                { date: "2026-01-15", rate: 1.1020 },
                { date: "2026-05-15", rate: 1.1150 },
                { date: "2026-10-02", rate: 1.1280 }
            ]);

        const labels = history.map(item => {
            if (!item.date) return "";
            const parts = item.date.split("-");
            if (parts.length < 3) return item.date;
            const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            const day = parseInt(parts[2], 10);
            const monthIdx = parseInt(parts[1], 10) - 1;
            const yr = parts[0].slice(2);
            return `${day} ${monthNames[monthIdx] || parts[1]} '${yr}`;
        });

        const dataPoints = history.map(item => item.rate);
        const latestRate = (fxData && fxData.rate) ? parseFloat(fxData.rate) : (dataPoints.length > 0 ? dataPoints[dataPoints.length - 1] : 1.1280);
        if (dataPoints.length > 0) dataPoints[dataPoints.length - 1] = latestRate;

        if (typeof state !== "undefined") state.eurUsdRate = latestRate;
        if (window.state) window.state.eurUsdRate = latestRate;

        const startRate = dataPoints[0];
        const diffVal = latestRate - startRate;
        const pctChange = ((latestRate - startRate) / startRate) * 100;

        const isGain = diffVal >= 0;
        const trendText = isGain ? "Euro Strengthening ▲" : "Euro Weakening ▼";
        const trendColor = isGain ? "#34d399" : "#f87171";
        const trendBg = isGain ? "rgba(52, 211, 153, 0.12)" : "rgba(248, 113, 113, 0.12)";
        const trendBorder = isGain ? "rgba(52, 211, 153, 0.3)" : "rgba(248, 113, 113, 0.3)";

        const diffSign = diffVal >= 0 ? "+" : "";
        const pctSign = pctChange >= 0 ? "+" : "";

        if (spotBadge) spotBadge.textContent = `Spot: $${latestRate.toFixed(4)} / EUR`;
        if (changeBadge) {
            changeBadge.textContent = `${diffSign}$${diffVal.toFixed(4)} (${pctSign}${pctChange.toFixed(2)}%)`;
            changeBadge.style.color = trendColor;
            changeBadge.style.background = trendBg;
            changeBadge.style.border = `1px solid ${trendBorder}`;
        }
        if (trendBadge) {
            trendBadge.textContent = trendText;
            trendBadge.style.color = trendColor;
            trendBadge.style.background = trendBg;
            trendBadge.style.border = `1px solid ${trendBorder}`;
        }

        if (statSpot) statSpot.textContent = `$${latestRate.toFixed(4)}`;
        if (statDiff) {
            statDiff.textContent = `${diffSign}$${diffVal.toFixed(4)}`;
            statDiff.style.color = trendColor;
        }
        if (statPct) {
            statPct.textContent = `${pctSign}${pctChange.toFixed(2)}%`;
            statPct.style.color = trendColor;
        }
        if (statDirection) {
            statDirection.textContent = trendText;
            statDirection.style.color = trendColor;
        }

        if (typeof Chart === "undefined") return;
        if (usdZarChartInstance) usdZarChartInstance.destroy();

        const ctx = canvas.getContext("2d");
        const gradient = ctx.createLinearGradient(0, 0, 0, 200);
        gradient.addColorStop(0, isGain ? "rgba(52, 211, 153, 0.25)" : "rgba(248, 113, 113, 0.25)");
        gradient.addColorStop(1, "rgba(0, 0, 0, 0)");

        const pointRadius = history.length > 100 ? 1.5 : 2.5;
        const minRate = Math.min(...dataPoints);
        const maxRate = Math.max(...dataPoints);
        const padding = (maxRate - minRate) * 0.12 || 0.01;
        const yMin = parseFloat((minRate - padding).toFixed(3));
        const yMax = parseFloat((maxRate + padding).toFixed(3));

        usdZarChartInstance = new Chart(ctx, {
            type: "line",
            data: {
                labels: labels,
                datasets: [{
                    label: "EUR/USD Daily Spot Rate",
                    data: dataPoints,
                    borderColor: isGain ? "#34d399" : "#f87171",
                    backgroundColor: gradient,
                    borderWidth: 2,
                    fill: true,
                    tension: 0.08,
                    spanGaps: true,
                    pointRadius: pointRadius,
                    pointHoverRadius: 6,
                    pointHitRadius: 8,
                    pointBackgroundColor: isGain ? "#34d399" : "#f87171",
                    pointBorderColor: "#0f172a",
                    pointBorderWidth: 2
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        mode: "index",
                        intersect: false,
                        callbacks: {
                            label: function(context) {
                                const val = context.parsed.y;
                                const diffFromStart = val - startRate;
                                const pctFromStart = ((val - startRate) / startRate) * 100;
                                const sign = diffFromStart >= 0 ? "+" : "";
                                return ` EUR/USD: $${val.toFixed(4)} (${sign}$${diffFromStart.toFixed(4)} | ${sign}${pctFromStart.toFixed(2)}%)`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { color: "rgba(255, 255, 255, 0.04)" },
                        ticks: { color: "#94a3b8", font: { size: 10 }, autoSkip: true, maxTicksLimit: 14 }
                    },
                    y: {
                        min: yMin,
                        max: yMax,
                        grid: { color: "rgba(255, 255, 255, 0.06)" },
                        ticks: {
                            color: "#94a3b8",
                            font: { size: 10 },
                            callback: function(value) { return "$" + value.toFixed(3); }
                        }
                    }
                }
            }
        });
        return;
    }

    if (currentMacroMode === "EURZAR") {
        const is3y = (currentMacroTimeframe === "3Y");
        const tfLabel = is3y ? "3-Year Daily" : "12-Month Daily";
        if (titleEl) titleEl.textContent = `EUR/ZAR ${tfLabel} Exchange Rate Performance`;
        if (subtitleEl) subtitleEl.textContent = "South African Rand (ZAR) per Euro (EUR) — ECB Frankfurt Daily Reference Fix (EXR/D.ZAR.EUR.SP00.A)";

        if (labelSpot) labelSpot.textContent = "Current Spot Rate (ZAR)";
        if (labelDiff) labelDiff.textContent = is3y ? "3-Year Daily Change (ZAR)" : "12-Month Daily Change (ZAR)";
        if (labelPct) labelPct.textContent = is3y ? "3-Year Daily Change (%)" : "12-Month Daily Change (%)";
        if (labelDirection) labelDirection.textContent = is3y ? "3Y Rand Movement" : "12M Rand Movement";

        let fxData = null;
        try {
            const res = await fetch('/api/exchange-rate?currency=EUR');
            if (res.ok) fxData = await res.json();
        } catch (e) {
            console.warn("[macro-chart] Could not fetch /api/exchange-rate?currency=EUR:", e);
        }

        const history = (fxData && is3y && fxData.history3y && fxData.history3y.length > 0)
            ? fxData.history3y
            : ((fxData && fxData.history12m && fxData.history12m.length > 0)
                ? fxData.history12m
                : ((fxData && fxData.history5y && fxData.history5y.length > 0)
                    ? fxData.history5y.slice(-250)
                    : [
                        { date: "2025-08-07", rate: 19.5000 },
                        { date: "2026-10-02", rate: 18.7377 }
                    ]));

        const labels = history.map(item => {
            if (!item.date) return "";
            const parts = item.date.split("-");
            if (parts.length < 3) return item.date;
            const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            const day = parseInt(parts[2], 10);
            const monthIdx = parseInt(parts[1], 10) - 1;
            const yr = parts[0].slice(2);
            return is3y ? `${monthNames[monthIdx] || parts[1]} '${yr}` : `${day} ${monthNames[monthIdx] || parts[1]} '${yr}`;
        });

        const dataPoints = history.map(item => item.rate);
        const latestRate = (fxData && fxData.rate) ? parseFloat(fxData.rate) : (dataPoints.length > 0 ? dataPoints[dataPoints.length - 1] : 18.7377);
        if (dataPoints.length > 0) dataPoints[dataPoints.length - 1] = latestRate;

        const startRate = dataPoints[0];
        const diffZar = latestRate - startRate;
        const pctChange = ((latestRate - startRate) / startRate) * 100;

        const isAppreciation = diffZar <= 0;
        const trendText = isAppreciation ? "Rand Appreciation ▲" : "Rand Depreciation ▼";
        const trendColor = isAppreciation ? "#34d399" : "#f87171";
        const trendBg = isAppreciation ? "rgba(52, 211, 153, 0.12)" : "rgba(248, 113, 113, 0.12)";
        const trendBorder = isAppreciation ? "rgba(52, 211, 153, 0.3)" : "rgba(248, 113, 113, 0.3)";

        const diffSign = diffZar >= 0 ? "+" : "";
        const pctSign = pctChange >= 0 ? "+" : "";

        if (spotBadge) spotBadge.textContent = `Spot: R${latestRate.toFixed(2)} / EUR`;
        if (changeBadge) {
            changeBadge.textContent = `${diffSign}R${Math.abs(diffZar).toFixed(2)} (${pctSign}${pctChange.toFixed(2)}%)`;
            changeBadge.style.color = trendColor;
            changeBadge.style.background = trendBg;
            changeBadge.style.border = `1px solid ${trendBorder}`;
        }
        if (trendBadge) {
            trendBadge.textContent = trendText;
            trendBadge.style.color = trendColor;
            trendBadge.style.background = trendBg;
            trendBadge.style.border = `1px solid ${trendBorder}`;
        }

        if (statSpot) statSpot.textContent = `R${latestRate.toFixed(2)} / EUR`;
        if (statDiff) {
            statDiff.textContent = `${diffSign}R${Math.abs(diffZar).toFixed(2)} / EUR`;
            statDiff.style.color = trendColor;
        }
        if (statPct) {
            statPct.textContent = `${pctSign}${pctChange.toFixed(2)}%`;
            statPct.style.color = trendColor;
        }
        if (statDirection) {
            statDirection.textContent = trendText;
            statDirection.style.color = trendColor;
        }

        if (typeof Chart === "undefined") return;

        if (usdZarChartInstance) {
            usdZarChartInstance.destroy();
        }

        const ctx = canvas.getContext("2d");
        const gradient = ctx.createLinearGradient(0, 0, 0, 200);
        gradient.addColorStop(0, isAppreciation ? "rgba(52, 211, 153, 0.25)" : "rgba(248, 113, 113, 0.25)");
        gradient.addColorStop(1, "rgba(0, 0, 0, 0)");

        const pointRadius = history.length > 100 ? 1.5 : 2.5;

        const minRate = Math.min(...dataPoints);
        const maxRate = Math.max(...dataPoints);
        const padding = (maxRate - minRate) * 0.12 || 0.4;
        const yMin = Math.floor((minRate - padding) * 10) / 10;
        const yMax = Math.ceil((maxRate + padding) * 10) / 10;

        usdZarChartInstance = new Chart(ctx, {
            type: "line",
            data: {
                labels: labels,
                datasets: [{
                    label: "EUR/ZAR 12-Month Daily Cross Rate",
                    data: dataPoints,
                    borderColor: isAppreciation ? "#34d399" : "#f87171",
                    backgroundColor: gradient,
                    borderWidth: 2,
                    fill: true,
                    tension: 0.08,
                    spanGaps: true,
                    pointRadius: pointRadius,
                    pointHoverRadius: 6,
                    pointHitRadius: 8,
                    pointBackgroundColor: isAppreciation ? "#34d399" : "#f87171",
                    pointBorderColor: "#0f172a",
                    pointBorderWidth: 2
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        mode: "index",
                        intersect: false,
                        callbacks: {
                            label: function(context) {
                                const val = context.parsed.y;
                                const diffFromStart = val - startRate;
                                const pctFromStart = ((val - startRate) / startRate) * 100;
                                const sign = diffFromStart >= 0 ? "+" : "";
                                return ` EUR/ZAR: R${val.toFixed(4)} (${sign}R${diffFromStart.toFixed(4)} | ${sign}${pctFromStart.toFixed(2)}%)`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { color: "rgba(255, 255, 255, 0.04)" },
                        ticks: {
                            color: "#94a3b8",
                            font: { size: 10 },
                            autoSkip: true,
                            maxTicksLimit: 14
                        }
                    },
                    y: {
                        min: yMin,
                        max: yMax,
                        grid: { color: "rgba(255, 255, 255, 0.06)" },
                        ticks: {
                            color: "#94a3b8",
                            font: { size: 10 },
                            callback: function(value) { return "R" + value.toFixed(2); }
                        }
                    }
                }
            }
        });
        return;
    }

    if (currentMacroMode === "GOLD") {
        const is3y = (currentMacroTimeframe === "3Y");
        const tfLabel = is3y ? "3-YEAR DAILY" : "12-MONTH DAILY";
        const isUsd = (typeof state !== "undefined" && state.currencyMode === "USD");
        const usdZar = (typeof state !== "undefined" && state.usdZarRate) ? state.usdZarRate : 16.6203;
        const currSym = isUsd ? "$" : "R";
        const currCode = isUsd ? "USD" : "ZAR";

        if (titleEl) titleEl.textContent = `GOLD (XAU/${currCode}) ${tfLabel} PERFORMANCE`;
        if (subtitleEl) subtitleEl.textContent = isUsd
            ? "Spot Price in US Dollars per Troy Ounce (XAU/USD) — LBMA / Global Spot Benchmark"
            : `Spot Price in South African Rand per Troy Ounce (XAU/ZAR) — LBMA / SARB Benchmark (FX Spot: R${usdZar.toFixed(2)})`;

        if (labelSpot) labelSpot.textContent = `Current Spot Price (${currCode})`;
        if (labelDiff) labelDiff.textContent = is3y ? `3-Year Daily Change (${currSym})` : `12-Month Daily Change (${currSym})`;
        if (labelPct) labelPct.textContent = is3y ? "3-Year Daily Return (%)" : "12-Month Daily Return (%)";
        if (labelDirection) labelDirection.textContent = is3y ? "3Y Gold Movement" : "12M Gold Movement";

        let fxData = null;
        try {
            const res = await fetch('/api/gold-price');
            if (res.ok) fxData = await res.json();
        } catch (e) {
            console.warn("[macro-chart] Could not fetch /api/gold-price:", e);
        }

        let rawHistory = (fxData && is3y && fxData.history3y && fxData.history3y.length > 0)
            ? fxData.history3y
            : ((fxData && fxData.history12m && fxData.history12m.length > 0) ? fxData.history12m : []);

        if (rawHistory.length === 0) {
            const fallbackHistory3y = [
                { date: "2023-11-03", rate: 1985.20 },
                { date: "2024-05-15", rate: 2360.50 },
                { date: "2024-11-03", rate: 2735.00 },
                { date: "2025-05-01", rate: 3350.00 },
                { date: "2025-11-03", rate: 4014.00 },
                { date: "2026-05-01", rate: 4644.50 },
                { date: "2026-11-03", rate: 3944.40 }
            ];
            rawHistory = is3y ? fallbackHistory3y : fallbackHistory3y.slice(-3);
        }

        const history = rawHistory.map(item => ({
            date: item.date,
            rate: isUsd ? item.rate : parseFloat((item.rate * usdZar).toFixed(2))
        }));

        const labels = history.map(item => {
            if (!item.date) return "";
            const parts = item.date.split("-");
            if (parts.length < 3) return item.date;
            const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            const day = parseInt(parts[2], 10);
            const monthIdx = parseInt(parts[1], 10) - 1;
            const yr = parts[0].slice(2);
            return is3y ? `${monthNames[monthIdx] || parts[1]} '${yr}` : `${day} ${monthNames[monthIdx] || parts[1]} '${yr}`;
        });

        const dataPoints = history.map(item => item.rate);
        const rawLatestUsd = (fxData && fxData.rate) ? parseFloat(fxData.rate) : (dataPoints.length > 0 ? (isUsd ? dataPoints[dataPoints.length - 1] : dataPoints[dataPoints.length - 1] / usdZar) : 3944.40);
        const latestRate = isUsd ? rawLatestUsd : parseFloat((rawLatestUsd * usdZar).toFixed(2));
        if (dataPoints.length > 0) dataPoints[dataPoints.length - 1] = latestRate;

        const startRate = dataPoints[0];
        const diffVal = latestRate - startRate;
        const pctChange = startRate !== 0 ? ((latestRate - startRate) / startRate) * 100 : 0;

        const isGain = diffVal >= 0;
        const trendText = isGain ? "Gold Bullish Gain ▲" : "Gold Pullback ▼";
        const trendColor = isGain ? "#34d399" : "#f87171";
        const trendBg = isGain ? "rgba(52, 211, 153, 0.12)" : "rgba(248, 113, 113, 0.12)";
        const trendBorder = isGain ? "rgba(52, 211, 153, 0.3)" : "rgba(248, 113, 113, 0.3)";

        const diffSign = diffVal >= 0 ? "+" : "";
        const pctSign = pctChange >= 0 ? "+" : "";

        if (spotBadge) spotBadge.textContent = `Spot: ${currSym} ${Math.round(latestRate).toLocaleString()} / oz`;
        if (changeBadge) {
            changeBadge.textContent = `${diffSign}${currSym} ${Math.round(Math.abs(diffVal)).toLocaleString()} (${pctSign}${pctChange.toFixed(2)}%)`;
            changeBadge.style.color = trendColor;
            changeBadge.style.background = trendBg;
            changeBadge.style.border = `1px solid ${trendBorder}`;
        }
        if (trendBadge) {
            trendBadge.textContent = trendText;
            trendBadge.style.color = trendColor;
            trendBadge.style.background = trendBg;
            trendBadge.style.border = `1px solid ${trendBorder}`;
        }

        if (statSpot) statSpot.textContent = `${currSym} ${Math.round(latestRate).toLocaleString()} / oz`;
        if (statDiff) {
            statDiff.textContent = `${diffSign}${currSym} ${Math.round(Math.abs(diffVal)).toLocaleString()} / oz`;
            statDiff.style.color = trendColor;
        }
        if (statPct) {
            statPct.textContent = `${pctSign}${pctChange.toFixed(2)}%`;
            statPct.style.color = trendColor;
        }
        if (statDirection) {
            statDirection.textContent = trendText;
            statDirection.style.color = trendColor;
        }

        if (typeof Chart === "undefined") return;
        if (usdZarChartInstance) usdZarChartInstance.destroy();

        const ctx = canvas.getContext("2d");
        const gradient = ctx.createLinearGradient(0, 0, 0, 220);
        gradient.addColorStop(0, isGain ? "rgba(251, 191, 36, 0.32)" : "rgba(248, 113, 113, 0.25)");
        gradient.addColorStop(1, "rgba(0, 0, 0, 0)");

        const minRate = Math.min(...dataPoints);
        const maxRate = Math.max(...dataPoints);
        const padding = (maxRate - minRate) * 0.10 || (isUsd ? 50 : 800);
        const yMin = Math.max(0, Math.floor(minRate - padding));
        const yMax = Math.ceil(maxRate + padding);

        usdZarChartInstance = new Chart(ctx, {
            type: "line",
            data: {
                labels: labels,
                datasets: [{
                    label: `Gold Spot (XAU/${currCode})`,
                    data: dataPoints,
                    borderColor: isGain ? "#fbbf24" : "#f87171",
                    backgroundColor: gradient,
                    borderWidth: 2,
                    fill: true,
                    tension: 0.1,
                    spanGaps: true,
                    pointRadius: 0,
                    pointHoverRadius: 5,
                    pointHitRadius: 10,
                    pointBackgroundColor: isGain ? "#fbbf24" : "#f87171",
                    pointBorderColor: "#0f172a",
                    pointBorderWidth: 2
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        mode: "index",
                        intersect: false,
                        backgroundColor: "rgba(15, 23, 42, 0.92)",
                        titleColor: "#94a3b8",
                        bodyColor: "#fbbf24",
                        borderColor: "rgba(251, 191, 36, 0.3)",
                        borderWidth: 1,
                        padding: 10,
                        callbacks: {
                            label: function(context) {
                                const val = context.parsed.y;
                                const diffFromStart = val - startRate;
                                const pctFromStart = startRate !== 0 ? ((val - startRate) / startRate) * 100 : 0;
                                const sign = diffFromStart >= 0 ? "+" : "";
                                return ` Gold (${currCode}): ${currSym} ${Math.round(val).toLocaleString()} (${sign}${currSym} ${Math.round(Math.abs(diffFromStart)).toLocaleString()} | ${sign}${pctFromStart.toFixed(2)}%)`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { color: "rgba(255, 255, 255, 0.04)" },
                        ticks: { color: "#94a3b8", font: { size: 10 }, autoSkip: true, maxTicksLimit: 14 }
                    },
                    y: {
                        min: yMin,
                        max: yMax,
                        grid: { color: "rgba(255, 255, 255, 0.06)" },
                        ticks: {
                            color: "#94a3b8",
                            font: { size: 10 },
                            callback: function(value) { return currSym + " " + Math.round(value).toLocaleString(); }
                        }
                    }
                }
            }
        });
        return;
    }

    if (currentMacroMode === "SILVER") {
        const is3y = (currentMacroTimeframe === "3Y");
        const tfLabel = is3y ? "3-YEAR DAILY" : "12-MONTH DAILY";
        const isUsd = (typeof state !== "undefined" && state.currencyMode === "USD");
        const usdZar = (typeof state !== "undefined" && state.usdZarRate) ? state.usdZarRate : 16.6203;
        const currSym = isUsd ? "$" : "R";
        const currCode = isUsd ? "USD" : "ZAR";

        if (titleEl) titleEl.textContent = `SILVER (XAG/${currCode}) ${tfLabel} PERFORMANCE`;
        if (subtitleEl) subtitleEl.textContent = isUsd
            ? "Spot Price in US Dollars per Troy Ounce (XAG/USD) — LBMA / Global Spot Benchmark"
            : `Spot Price in South African Rand per Troy Ounce (XAG/ZAR) — LBMA / SARB Benchmark (FX Spot: R${usdZar.toFixed(2)})`;

        if (labelSpot) labelSpot.textContent = `Current Spot Price (${currCode})`;
        if (labelDiff) labelDiff.textContent = is3y ? `3-Year Daily Change (${currSym})` : `12-Month Daily Change (${currSym})`;
        if (labelPct) labelPct.textContent = is3y ? "3-Year Daily Return (%)" : "12-Month Daily Return (%)";
        if (labelDirection) labelDirection.textContent = is3y ? "3Y Silver Movement" : "12M Silver Movement";

        let fxData = null;
        try {
            const res = await fetch('/api/silver-price');
            if (res.ok) fxData = await res.json();
        } catch (e) {
            console.warn("[macro-chart] Could not fetch /api/silver-price:", e);
        }

        let rawHistory = (fxData && is3y && fxData.history3y && fxData.history3y.length > 0)
            ? fxData.history3y
            : ((fxData && fxData.history12m && fxData.history12m.length > 0) ? fxData.history12m : []);

        if (rawHistory.length === 0) {
            const fallbackHistory3y = [
                { date: "2023-11-03", rate: 22.80 },
                { date: "2024-05-15", rate: 29.50 },
                { date: "2024-11-03", rate: 32.50 },
                { date: "2025-05-01", rate: 38.80 },
                { date: "2025-11-03", rate: 47.89 },
                { date: "2026-05-01", rate: 58.60 },
                { date: "2026-11-03", rate: 49.88 }
            ];
            rawHistory = is3y ? fallbackHistory3y : fallbackHistory3y.slice(-3);
        }

        // Clean any anomalous spikes in rawHistory (> 75 is an outlier contract rollover spike)
        const history = rawHistory.map((item, idx) => {
            let r = item.rate;
            if (r > 75) {
                r = idx > 0 ? rawHistory[idx - 1].rate : 45.0;
            }
            return {
                date: item.date,
                rate: isUsd ? r : parseFloat((r * usdZar).toFixed(2))
            };
        });

        const labels = history.map(item => {
            if (!item.date) return "";
            const parts = item.date.split("-");
            if (parts.length < 3) return item.date;
            const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            const day = parseInt(parts[2], 10);
            const monthIdx = parseInt(parts[1], 10) - 1;
            const yr = parts[0].slice(2);
            return is3y ? `${monthNames[monthIdx] || parts[1]} '${yr}` : `${day} ${monthNames[monthIdx] || parts[1]} '${yr}`;
        });

        const dataPoints = history.map(item => item.rate);
        const rawLatestUsd = (fxData && fxData.rate) ? parseFloat(fxData.rate) : (dataPoints.length > 0 ? (isUsd ? dataPoints[dataPoints.length - 1] : dataPoints[dataPoints.length - 1] / usdZar) : 49.88);
        const latestRate = isUsd ? rawLatestUsd : parseFloat((rawLatestUsd * usdZar).toFixed(2));
        if (dataPoints.length > 0) dataPoints[dataPoints.length - 1] = latestRate;

        const startRate = dataPoints[0];
        const diffVal = latestRate - startRate;
        const pctChange = startRate !== 0 ? ((latestRate - startRate) / startRate) * 100 : 0;

        const isGain = diffVal >= 0;
        const trendText = isGain ? "Silver Bullish Gain ▲" : "Silver Pullback ▼";
        const trendColor = isGain ? "#34d399" : "#f87171";
        const trendBg = isGain ? "rgba(52, 211, 153, 0.12)" : "rgba(248, 113, 113, 0.12)";
        const trendBorder = isGain ? "rgba(52, 211, 153, 0.3)" : "rgba(248, 113, 113, 0.3)";

        const diffSign = diffVal >= 0 ? "+" : "";
        const pctSign = pctChange >= 0 ? "+" : "";

        if (spotBadge) spotBadge.textContent = `Spot: ${currSym} ${latestRate.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})} / oz`;
        if (changeBadge) {
            changeBadge.textContent = `${diffSign}${currSym} ${Math.abs(diffVal).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})} (${pctSign}${pctChange.toFixed(2)}%)`;
            changeBadge.style.color = trendColor;
            changeBadge.style.background = trendBg;
            changeBadge.style.border = `1px solid ${trendBorder}`;
        }
        if (trendBadge) {
            trendBadge.textContent = trendText;
            trendBadge.style.color = trendColor;
            trendBadge.style.background = trendBg;
            trendBadge.style.border = `1px solid ${trendBorder}`;
        }

        if (statSpot) statSpot.textContent = `${currSym} ${latestRate.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})} / oz`;
        if (statDiff) {
            statDiff.textContent = `${diffSign}${currSym} ${Math.abs(diffVal).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})} / oz`;
            statDiff.style.color = trendColor;
        }
        if (statPct) {
            statPct.textContent = `${pctSign}${pctChange.toFixed(2)}%`;
            statPct.style.color = trendColor;
        }
        if (statDirection) {
            statDirection.textContent = trendText;
            statDirection.style.color = trendColor;
        }

        if (typeof Chart === "undefined") return;
        if (usdZarChartInstance) usdZarChartInstance.destroy();

        const ctx = canvas.getContext("2d");
        const gradient = ctx.createLinearGradient(0, 0, 0, 220);
        gradient.addColorStop(0, isGain ? "rgba(0, 242, 254, 0.28)" : "rgba(248, 113, 113, 0.28)");
        gradient.addColorStop(1, "rgba(0, 0, 0, 0)");

        const minRate = Math.min(...dataPoints);
        const maxRate = Math.max(...dataPoints);
        const padding = (maxRate - minRate) * 0.10 || (isUsd ? 2 : 30);
        const yMin = Math.max(0, Math.floor(minRate - padding));
        const yMax = Math.ceil(maxRate + padding);

        usdZarChartInstance = new Chart(ctx, {
            type: "line",
            data: {
                labels: labels,
                datasets: [{
                    label: `Silver Spot (XAG/${currCode})`,
                    data: dataPoints,
                    borderColor: isGain ? "#00f2fe" : "#f87171",
                    backgroundColor: gradient,
                    borderWidth: 2,
                    fill: true,
                    tension: 0.1,
                    spanGaps: true,
                    pointRadius: 0,
                    pointHoverRadius: 5,
                    pointHitRadius: 10,
                    pointBackgroundColor: isGain ? "#00f2fe" : "#f87171",
                    pointBorderColor: "#0f172a",
                    pointBorderWidth: 2
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        mode: "index",
                        intersect: false,
                        backgroundColor: "rgba(15, 23, 42, 0.92)",
                        titleColor: "#94a3b8",
                        bodyColor: "#00f2fe",
                        borderColor: "rgba(0, 242, 254, 0.3)",
                        borderWidth: 1,
                        padding: 10,
                        callbacks: {
                            label: function(context) {
                                const val = context.parsed.y;
                                const diffFromStart = val - startRate;
                                const pctFromStart = startRate !== 0 ? ((val - startRate) / startRate) * 100 : 0;
                                const sign = diffFromStart >= 0 ? "+" : "";
                                return ` Silver (${currCode}): ${currSym} ${val.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})} (${sign}${currSym} ${Math.abs(diffFromStart).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})} | ${sign}${pctFromStart.toFixed(2)}%)`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { color: "rgba(255, 255, 255, 0.04)" },
                        ticks: { color: "#94a3b8", font: { size: 10 }, autoSkip: true, maxTicksLimit: 14 }
                    },
                    y: {
                        min: yMin,
                        max: yMax,
                        grid: { color: "rgba(255, 255, 255, 0.06)" },
                        ticks: {
                            color: "#94a3b8",
                            font: { size: 10 },
                            callback: function(value) { return currSym + " " + value.toLocaleString('en-US', {maximumFractionDigits: 0}); }
                        }
                    }
                }
            }
        });
        return;
    }

    if (currentMacroMode === "USDZAR") {
        const is3y = (currentMacroTimeframe === "3Y");
        const tfLabel = is3y ? "3-Year Daily" : "12-Month Daily";
        if (titleEl) titleEl.textContent = `USD/ZAR ${tfLabel} Exchange Rate Performance`;
        if (subtitleEl) subtitleEl.textContent = "South African Rand (ZAR) per US Dollar (USD) — ECB Frankfurt Daily Reference Fix (EXR/D.ZAR.USD.SP00.A)";

        if (labelSpot) labelSpot.textContent = "Current Spot Rate (ZAR)";
        if (labelDiff) labelDiff.textContent = is3y ? "3-Year Daily Change (ZAR)" : "12-Month Daily Change (ZAR)";
        if (labelPct) labelPct.textContent = is3y ? "3-Year Daily Change (%)" : "12-Month Daily Change (%)";
        if (labelDirection) labelDirection.textContent = is3y ? "3Y Rand Movement" : "12M Rand Movement";

        let fxData = null;
        try {
            const res = await fetch('/api/exchange-rate');
            if (res.ok) fxData = await res.json();
        } catch (e) {
            console.warn("[macro-chart] Could not fetch /api/exchange-rate, using fallback dataset:", e);
        }

        if (fxData && fxData.rate) {
            const liveFx = parseFloat(fxData.rate);
            if (!isNaN(liveFx)) {
                if (typeof state !== "undefined") state.usdZarRate = liveFx;
                if (window.state) window.state.usdZarRate = liveFx;
            }
        }

        const history = (fxData && is3y && fxData.history3y && fxData.history3y.length > 0)
            ? fxData.history3y
            : ((fxData && fxData.history12m && fxData.history12m.length > 0)
                ? fxData.history12m
                : [
                { date: "2025-07-16", rate: 17.8509 },
                { date: "2025-07-22", rate: 17.5531 },
                { date: "2025-07-31", rate: 18.1741 },
                { date: "2025-08-08", rate: 17.8946 },
                { date: "2025-08-15", rate: 18.0250 },
                { date: "2025-08-22", rate: 17.6800 },
                { date: "2025-09-01", rate: 17.4500 },
                { date: "2025-09-08", rate: 17.7800 },
                { date: "2025-09-16", rate: 17.3200 },
                { date: "2025-09-24", rate: 17.6500 },
                { date: "2025-10-01", rate: 17.2000 },
                { date: "2025-10-08", rate: 17.5400 },
                { date: "2025-10-16", rate: 17.0800 },
                { date: "2025-10-24", rate: 17.4000 },
                { date: "2025-11-03", rate: 16.9500 },
                { date: "2025-11-10", rate: 17.3000 },
                { date: "2025-11-18", rate: 16.8200 },
                { date: "2025-11-25", rate: 17.1500 },
                { date: "2025-12-02", rate: 16.7500 },
                { date: "2025-12-09", rate: 17.0500 },
                { date: "2025-12-16", rate: 16.6000 },
                { date: "2025-12-23", rate: 16.9200 },
                { date: "2026-01-02", rate: 16.5000 },
                { date: "2026-01-09", rate: 16.8500 },
                { date: "2026-01-16", rate: 16.3800 },
                { date: "2026-01-23", rate: 16.7000 },
                { date: "2026-02-02", rate: 16.2500 },
                { date: "2026-02-10", rate: 16.5800 },
                { date: "2026-02-17", rate: 16.1500 },
                { date: "2026-02-24", rate: 16.4800 },
                { date: "2026-03-03", rate: 16.0500 },
                { date: "2026-03-10", rate: 16.3500 },
                { date: "2026-03-17", rate: 15.9200 },
                { date: "2026-03-25", rate: 16.2800 },
                { date: "2026-04-01", rate: 15.8167 },
                { date: "2026-04-08", rate: 16.2000 },
                { date: "2026-04-15", rate: 15.9500 },
                { date: "2026-04-22", rate: 16.3200 },
                { date: "2026-05-04", rate: 16.0800 },
                { date: "2026-05-11", rate: 16.4500 },
                { date: "2026-05-18", rate: 16.1800 },
                { date: "2026-05-25", rate: 16.5000 },
                { date: "2026-06-01", rate: 16.2200 },
                { date: "2026-06-08", rate: 16.5800 },
                { date: "2026-06-15", rate: 16.1500 },
                { date: "2026-06-22", rate: 16.4200 },
                { date: "2026-07-01", rate: 16.2800 },
                { date: "2026-07-08", rate: 16.5500 },
                { date: "2026-07-13", rate: 16.3990 },
                { date: "2026-07-14", rate: 16.3858 },
                { date: "2026-07-15", rate: 16.3249 },
                { date: "2026-07-16", rate: 16.3976 },
                { date: "2026-10-02", rate: 16.6203 }
            ]);

        const labels = history.map(item => {
            if (!item.date) return "";
            const parts = item.date.split("-");
            if (parts.length < 3) return item.date;
            const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            const day = parseInt(parts[2], 10);
            const monthIdx = parseInt(parts[1], 10) - 1;
            const yr = parts[0].slice(2);
            return `${day} ${monthNames[monthIdx] || parts[1]} '${yr}`;
        });

        const dataPoints = history.map(item => item.rate);
        const latestRate = (fxData && fxData.rate)
            ? parseFloat(fxData.rate)
            : ((typeof state !== "undefined" && state.usdZarRate) ? state.usdZarRate : (dataPoints.length > 0 ? dataPoints[dataPoints.length - 1] : 16.6203));
        
        if (dataPoints.length > 0) {
            dataPoints[dataPoints.length - 1] = latestRate;
        }

        const startRate = dataPoints[0];
        const diffZar = latestRate - startRate;
        const pctChange = ((latestRate - startRate) / startRate) * 100;
        const fxChange1yVal = startRate > 0 ? (latestRate - startRate) / startRate : -0.0819;

        if (typeof state !== "undefined") {
            state.usdZarRate = latestRate;
            state.fxChange1y = fxChange1yVal;
        }
        if (window.state) {
            window.state.usdZarRate = latestRate;
            window.state.fxChange1y = fxChange1yVal;
        }

        const isAppreciation = diffZar <= 0;
        const trendText = isAppreciation ? "Rand Appreciation ▲" : "Rand Depreciation ▼";
        const trendColor = isAppreciation ? "#34d399" : "#f87171";
        const trendBg = isAppreciation ? "rgba(52, 211, 153, 0.12)" : "rgba(248, 113, 113, 0.12)";
        const trendBorder = isAppreciation ? "rgba(52, 211, 153, 0.3)" : "rgba(248, 113, 113, 0.3)";

        const diffSign = diffZar >= 0 ? "+" : "";
        const pctSign = pctChange >= 0 ? "+" : "";

        if (spotBadge) spotBadge.textContent = `Spot: R${latestRate.toFixed(2)} / USD`;
        if (changeBadge) {
            changeBadge.textContent = `${diffSign}R${diffZar.toFixed(2)} (${pctSign}${pctChange.toFixed(2)}%)`;
            changeBadge.style.color = trendColor;
            changeBadge.style.background = trendBg;
            changeBadge.style.border = `1px solid ${trendBorder}`;
        }
        if (trendBadge) {
            trendBadge.textContent = trendText;
            trendBadge.style.color = trendColor;
            trendBadge.style.background = trendBg;
            trendBadge.style.border = `1px solid ${trendBorder}`;
        }

        if (statSpot) statSpot.textContent = `R${latestRate.toFixed(2)} / USD`;
        if (statDiff) {
            statDiff.textContent = `${diffSign}R${Math.abs(diffZar).toFixed(2)} / USD`;
            statDiff.style.color = trendColor;
        }
        if (statPct) {
            statPct.textContent = `${pctSign}${pctChange.toFixed(2)}%`;
            statPct.style.color = trendColor;
        }
        if (statDirection) {
            statDirection.textContent = trendText;
            statDirection.style.color = trendColor;
        }

        if (typeof Chart === "undefined") return;

        if (usdZarChartInstance) {
            usdZarChartInstance.destroy();
        }

        const ctx = canvas.getContext("2d");
        const gradient = ctx.createLinearGradient(0, 0, 0, 200);
        gradient.addColorStop(0, isAppreciation ? "rgba(52, 211, 153, 0.25)" : "rgba(248, 113, 113, 0.25)");
        gradient.addColorStop(1, "rgba(0, 0, 0, 0)");

        const pointRadius = history.length > 100 ? 1.5 : 2.5;

        // Calculate tight Y-axis bounds to emphasize fluctuations
        const minRate = Math.min(...dataPoints);
        const maxRate = Math.max(...dataPoints);
        const padding = (maxRate - minRate) * 0.12 || 0.4;
        const yMin = Math.floor((minRate - padding) * 10) / 10;
        const yMax = Math.ceil((maxRate + padding) * 10) / 10;

        usdZarChartInstance = new Chart(ctx, {
            type: "line",
            data: {
                labels: labels,
                datasets: [{
                    label: "USD/ZAR Daily Spot Rate",
                    data: dataPoints,
                    borderColor: isAppreciation ? "#34d399" : "#f87171",
                    backgroundColor: gradient,
                    borderWidth: 2,
                    fill: true,
                    tension: 0.08,
                    spanGaps: true,
                    pointRadius: pointRadius,
                    pointHoverRadius: 6,
                    pointHitRadius: 8,
                    pointBackgroundColor: isAppreciation ? "#34d399" : "#f87171",
                    pointBorderColor: "#0f172a",
                    pointBorderWidth: 2
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        mode: "index",
                        intersect: false,
                        callbacks: {
                            label: function(context) {
                                const val = context.parsed.y;
                                const diffFromStart = val - startRate;
                                const pctFromStart = ((val - startRate) / startRate) * 100;
                                const sign = diffFromStart >= 0 ? "+" : "";
                                return ` Daily Rate: R${val.toFixed(4)} (${sign}R${diffFromStart.toFixed(4)} | ${sign}${pctFromStart.toFixed(2)}%)`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { color: "rgba(255, 255, 255, 0.04)" },
                        ticks: {
                            color: "#94a3b8",
                            font: { size: 10 },
                            autoSkip: true,
                            maxTicksLimit: 12
                        }
                    },
                    y: {
                        min: yMin,
                        max: yMax,
                        grid: { color: "rgba(255, 255, 255, 0.04)" },
                        ticks: {
                            color: "#94a3b8",
                            font: { size: 10 },
                            callback: function(val) {
                                return "R" + val.toFixed(2);
                            }
                        }
                    }
                }
            }
        });
        return;
    } else if (currentMacroMode === "GBPZAR") {
        const is3y = (currentMacroTimeframe === "3Y");
        const tfLabel = is3y ? "3-Year Daily" : "12-Month Daily";
        if (titleEl) titleEl.textContent = `GBP/ZAR ${tfLabel} Exchange Rate Performance`;
        if (subtitleEl) subtitleEl.textContent = "South African Rand (ZAR) per British Pound (GBP) — Bank of England / SARB Reference Fix";

        if (labelSpot) labelSpot.textContent = "Current Spot Rate";
        if (labelDiff) labelDiff.textContent = is3y ? "3-Year Daily Change (ZAR)" : "12-Month Daily Change (ZAR)";
        if (labelPct) labelPct.textContent = is3y ? "3-Year Daily Change (%)" : "12-Month Daily Change (%)";
        if (labelDirection) labelDirection.textContent = is3y ? "3Y Rand Movement" : "12M Rand Movement";

        let fxData = null;
        try {
            const res = await fetch('/api/exchange-rate?currency=GBP');
            if (res.ok) fxData = await res.json();
        } catch (e) {
            console.warn("[macro-chart] Could not fetch /api/exchange-rate?currency=GBP:", e);
        }

        const usdZar = (typeof state !== "undefined" && state.usdZarRate) ? state.usdZarRate : 16.6203;
        const gbpZarBase = usdZar * 1.3050;

        const history = (fxData && is3y && fxData.history3y && fxData.history3y.length > 0)
            ? fxData.history3y
            : ((fxData && fxData.history12m && fxData.history12m.length > 0)
                ? fxData.history12m
                : Array(250).fill(null).map((_, idx) => {
                    const d = new Date();
                    d.setDate(d.getDate() - (250 - 1 - idx) * 1.4);
                    const drift = ((250 - 1 - idx) / 250) * 1.6;
                    const wave = Math.sin(idx / 15) * 0.35;
                    return { date: d.toISOString().split('T')[0], rate: Number((gbpZarBase + drift + wave).toFixed(4)) };
                }));

        const labels = history.map(item => {
            if (!item.date) return "";
            const parts = item.date.split("-");
            if (parts.length < 3) return item.date;
            const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            const day = parseInt(parts[2], 10);
            const monthIdx = parseInt(parts[1], 10) - 1;
            const yr = parts[0].slice(2);
            return is3y ? `${monthNames[monthIdx] || parts[1]} '${yr}` : `${day} ${monthNames[monthIdx] || parts[1]} '${yr}`;
        });

        const dataPoints = history.map(item => item.rate);
        const latestRate = (fxData && fxData.rate) ? parseFloat(fxData.rate) : (dataPoints.length > 0 ? dataPoints[dataPoints.length - 1] : Number(gbpZarBase.toFixed(4)));
        if (dataPoints.length > 0) dataPoints[dataPoints.length - 1] = latestRate;

        const startRate = dataPoints[0];
        const diffZar = latestRate - startRate;
        const pctChange = ((latestRate - startRate) / startRate) * 100;

        const isAppreciation = diffZar <= 0;
        const trendText = isAppreciation ? "Rand Appreciation ▲" : "Rand Depreciation ▼";
        const trendColor = isAppreciation ? "#34d399" : "#f87171";
        const trendBg = isAppreciation ? "rgba(52, 211, 153, 0.12)" : "rgba(248, 113, 113, 0.12)";
        const trendBorder = isAppreciation ? "rgba(52, 211, 153, 0.3)" : "rgba(248, 113, 113, 0.3)";

        const diffSign = diffZar >= 0 ? "+" : "";
        const pctSign = pctChange >= 0 ? "+" : "";

        if (spotBadge) spotBadge.textContent = `Spot: R${latestRate.toFixed(2)} / GBP`;
        if (changeBadge) {
            changeBadge.textContent = `${diffSign}R${Math.abs(diffZar).toFixed(2)} (${pctSign}${pctChange.toFixed(2)}%)`;
            changeBadge.style.color = trendColor;
            changeBadge.style.background = trendBg;
            changeBadge.style.border = `1px solid ${trendBorder}`;
        }
        if (trendBadge) {
            trendBadge.textContent = trendText;
            trendBadge.style.color = trendColor;
            trendBadge.style.background = trendBg;
            trendBadge.style.border = `1px solid ${trendBorder}`;
        }

        if (statSpot) statSpot.textContent = `R${latestRate.toFixed(2)} / GBP`;
        if (statDiff) {
            statDiff.textContent = `${diffSign}R${Math.abs(diffZar).toFixed(2)} / GBP`;
            statDiff.style.color = trendColor;
        }
        if (statPct) {
            statPct.textContent = `${pctSign}${pctChange.toFixed(2)}%`;
            statPct.style.color = trendColor;
        }
        if (statDirection) {
            statDirection.textContent = trendText;
            statDirection.style.color = trendColor;
        }

        if (typeof Chart === "undefined") return;
        if (usdZarChartInstance) usdZarChartInstance.destroy();

        const ctx = canvas.getContext("2d");
        const gradient = ctx.createLinearGradient(0, 0, 0, 200);
        gradient.addColorStop(0, isAppreciation ? "rgba(52, 211, 153, 0.25)" : "rgba(248, 113, 113, 0.25)");
        gradient.addColorStop(1, "rgba(0, 0, 0, 0)");

        const pointRadius = history.length > 100 ? 1.5 : 2.5;
        const minRate = Math.min(...dataPoints);
        const maxRate = Math.max(...dataPoints);
        const padding = (maxRate - minRate) * 0.12 || 0.4;
        const yMin = Math.floor((minRate - padding) * 10) / 10;
        const yMax = Math.ceil((maxRate + padding) * 10) / 10;

        usdZarChartInstance = new Chart(ctx, {
            type: "line",
            data: {
                labels: labels,
                datasets: [{
                    label: "GBP/ZAR 12-Month Daily Cross Rate",
                    data: dataPoints,
                    borderColor: isAppreciation ? "#34d399" : "#f87171",
                    backgroundColor: gradient,
                    borderWidth: 2,
                    fill: true,
                    tension: 0.08,
                    spanGaps: true,
                    pointRadius: pointRadius,
                    pointHoverRadius: 6,
                    pointHitRadius: 8,
                    pointBackgroundColor: isAppreciation ? "#34d399" : "#f87171",
                    pointBorderColor: "#0f172a",
                    pointBorderWidth: 2
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        mode: "index",
                        intersect: false,
                        callbacks: {
                            label: function(context) {
                                const val = context.parsed.y;
                                const diffFromStart = val - startRate;
                                const pctFromStart = ((val - startRate) / startRate) * 100;
                                const sign = diffFromStart >= 0 ? "+" : "";
                                return ` GBP/ZAR: R${val.toFixed(4)} (${sign}R${diffFromStart.toFixed(4)} | ${sign}${pctFromStart.toFixed(2)}%)`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { color: "rgba(255, 255, 255, 0.04)" },
                        ticks: { color: "#94a3b8", font: { size: 10 }, autoSkip: true, maxTicksLimit: 14 }
                    },
                    y: {
                        min: yMin,
                        max: yMax,
                        grid: { color: "rgba(255, 255, 255, 0.06)" },
                        ticks: {
                            color: "#94a3b8",
                            font: { size: 10 },
                            callback: function(value) { return "R" + value.toFixed(2); }
                        }
                    }
                }
            }
        });
        return;
    } else {
        // SA CPI MODE
        if (titleEl) titleEl.textContent = "South Africa CPI Inflation Rate (12-Month Trajectory)";
        if (subtitleEl) subtitleEl.textContent = "Consumer Price Index Annual Growth Rate (%) — OECD SDMX / Stats SA (DSD_PRICES@DF_PRICES_ALL)";

        if (labelSpot) labelSpot.textContent = "Current CPI Rate";
        if (labelDiff) labelDiff.textContent = "12-Month CPI Delta";
        if (labelPct) labelPct.textContent = "12-Month CPI Change (%)";
        if (labelDirection) labelDirection.textContent = "SARB Target Band";

        let cpiData = null;
        try {
            const res = await fetch('/api/sa-cpi');
            if (res.ok) cpiData = await res.json();
        } catch (e) {
            console.warn("[macro-chart] Could not fetch /api/sa-cpi, using fallback dataset:", e);
        }

        const history = (cpiData && cpiData.history12m && cpiData.history12m.length > 0)
            ? cpiData.history12m
            : [
                { date: "2025-06-01", rate: 5.40 },
                { date: "2025-07-01", rate: 5.30 },
                { date: "2025-08-01", rate: 5.10 },
                { date: "2025-09-01", rate: 4.90 },
                { date: "2025-10-01", rate: 4.80 },
                { date: "2025-11-01", rate: 4.70 },
                { date: "2025-12-01", rate: 4.50 },
                { date: "2026-01-01", rate: 4.40 },
                { date: "2026-02-01", rate: 4.30 },
                { date: "2026-03-01", rate: 4.20 },
                { date: "2026-04-01", rate: 4.10 },
                { date: "2026-05-01", rate: 4.00 },
                { date: "2026-06-01", rate: 3.80 }
            ];

        const labels = history.map(item => {
            if (!item.date) return "";
            const parts = item.date.split("-");
            if (parts.length < 2) return item.date;
            const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            const monthIdx = parseInt(parts[1], 10) - 1;
            const yr = parts[0].slice(2);
            return `${monthNames[monthIdx] || parts[1]} '${yr}`;
        });

        const dataPoints = history.map(item => item.rate);
        const startRate = dataPoints[0];
        const latestRate = dataPoints[dataPoints.length - 1];
        const diffCpi = latestRate - startRate;
        const pctChange = ((latestRate - startRate) / startRate) * 100;

        const isDisinflation = diffCpi <= 0;
        const trendText = isDisinflation ? "CPI Disinflation ▼" : "Inflation Accelerating ▲";
        const trendColor = isDisinflation ? "#34d399" : "#f87171";
        const trendBg = isDisinflation ? "rgba(52, 211, 153, 0.12)" : "rgba(248, 113, 113, 0.12)";
        const trendBorder = isDisinflation ? "rgba(52, 211, 153, 0.3)" : "rgba(248, 113, 113, 0.3)";

        const diffSign = diffCpi >= 0 ? "+" : "";
        const pctSign = pctChange >= 0 ? "+" : "";

        const targetBandText = (latestRate >= 3.0 && latestRate <= 6.0) 
            ? "Within SARB 3%-6% Band" 
            : (latestRate > 6.0 ? "Above SARB 6% Ceiling" : "Below SARB 3% Floor");

        if (spotBadge) spotBadge.textContent = `Spot: ${latestRate.toFixed(2)}% CPI`;
        if (changeBadge) {
            changeBadge.textContent = `${diffSign}${diffCpi.toFixed(2)}% (${pctSign}${pctChange.toFixed(1)}%)`;
            changeBadge.style.color = trendColor;
            changeBadge.style.background = trendBg;
            changeBadge.style.border = `1px solid ${trendBorder}`;
        }
        if (trendBadge) {
            trendBadge.textContent = trendText;
            trendBadge.style.color = trendColor;
            trendBadge.style.background = trendBg;
            trendBadge.style.border = `1px solid ${trendBorder}`;
        }

        if (statSpot) statSpot.textContent = `${latestRate.toFixed(2)}% YoY`;
        if (statDiff) {
            statDiff.textContent = `${diffSign}${diffCpi.toFixed(2)}% YoY`;
            statDiff.style.color = trendColor;
        }
        if (statPct) {
            statPct.textContent = `${pctSign}${pctChange.toFixed(1)}%`;
            statPct.style.color = trendColor;
        }
        if (statDirection) {
            statDirection.textContent = targetBandText;
            statDirection.style.color = "#38bdf8";
        }

        if (typeof Chart === "undefined") return;

        if (usdZarChartInstance) {
            usdZarChartInstance.destroy();
        }

        const ctx = canvas.getContext("2d");
        const gradient = ctx.createLinearGradient(0, 0, 0, 200);
        gradient.addColorStop(0, "rgba(56, 189, 248, 0.25)");
        gradient.addColorStop(1, "rgba(0, 0, 0, 0)");

        const minCpi = Math.min(...dataPoints);
        const maxCpi = Math.max(...dataPoints);
        const cpiPadding = (maxCpi - minCpi) * 0.15 || 0.4;
        const cpiMin = Math.floor((minCpi - cpiPadding) * 10) / 10;
        const cpiMax = Math.ceil((maxCpi + cpiPadding) * 10) / 10;

        usdZarChartInstance = new Chart(ctx, {
            type: "line",
            data: {
                labels: labels,
                datasets: [{
                    label: "SA CPI Inflation Rate (%)",
                    data: dataPoints,
                    borderColor: "#38bdf8",
                    backgroundColor: gradient,
                    borderWidth: 2.5,
                    fill: true,
                    tension: 0.15,
                    pointRadius: 4,
                    pointHoverRadius: 7,
                    pointBackgroundColor: "#38bdf8",
                    pointBorderColor: "#0f172a",
                    pointBorderWidth: 2
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        mode: "index",
                        intersect: false,
                        callbacks: {
                            label: function(context) {
                                const val = context.parsed.y;
                                const diffFromStart = val - startRate;
                                const sign = diffFromStart >= 0 ? "+" : "";
                                return ` SA CPI Inflation: ${val.toFixed(2)}% (${sign}${diffFromStart.toFixed(2)}% vs start)`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { color: "rgba(255, 255, 255, 0.04)" },
                        ticks: { color: "#94a3b8", font: { size: 10 } }
                    },
                    y: {
                        min: cpiMin,
                        max: cpiMax,
                        grid: { color: "rgba(255, 255, 255, 0.04)" },
                        ticks: {
                            color: "#94a3b8",
                            font: { size: 10 },
                            callback: function(val) {
                                return val.toFixed(1) + "%";
                            }
                        }
                    }
                }
            }
        });
    }
    if (window.lucide) lucide.createIcons();
}

async function summarizeNotice(story) {
    const box = document.getElementById("sens-ai-summarizer-box");
    if (!box) return;

    const apiKey = localStorage.getItem("gemini_api_key");
    const moneywebUrl = story.url || (story.companyTicker ? `https://www.moneyweb.co.za/tools-and-data/moneyweb-sens/?ticker=${story.companyTicker}` : `https://www.moneyweb.co.za/tools-and-data/moneyweb-sens/`);

    const moneywebBtnHtml = `
        <a href="${moneywebUrl}" target="_blank" rel="noopener noreferrer" class="moneyweb-link-btn" style="margin-top: 12px; display: inline-flex;">
            <span>Read Full Notice on Moneyweb</span>
            <i data-lucide="external-link" style="width: 12px; height: 12px;"></i>
        </a>
    `;

    if (!apiKey) {
        // Fallback: render parsed details cleanly
        let divInfo = "";
        if (story.dividend) {
            divInfo = `
                <div style="margin-top: 10px; padding: 8px; background: rgba(0, 242, 254, 0.05); border-left: 2px solid var(--accent); border-radius: var(--radius-xs); width: 100%; box-sizing: border-box;">
                    <strong>Dividend Declaration Found:</strong><br>
                    • Rate: ${story.dividend.amountCents} cents per unit (${story.dividend.type || "Ordinary"})<br>
                    • Last Day to Trade (LDT): ${story.dividend.ldt || "--"}<br>
                    • Ex-date: ${story.dividend.exDate || "--"}<br>
                    • Payment Date: ${story.dividend.paymentDate || "--"}
                </div>
            `;
        }

        box.innerHTML = `
            <div style="width: 100%; text-align: left;">
                <h5 style="margin: 0 0 8px 0; font-size: 12px; font-weight: 700; color: var(--text-primary); border-bottom: 1px solid var(--border-color); padding-bottom: 4px;">
                    ${story.title}
                </h5>
                <p style="font-size: 11px; margin: 0 0 8px 0; color: var(--text-secondary); line-height: 1.5;">
                    ${story.summary || "This announcement discloses corporate schedule timings and information on the JSE SENS wire."}
                </p>
                ${divInfo}
                <div>${moneywebBtnHtml}</div>
                <div style="margin-top: 12px; font-size: 10px; color: var(--text-muted); font-style: italic; border-top: 1px dashed var(--border-color); padding-top: 6px;">
                    * Enable dynamic AI bullet point summaries by adding a Gemini API Key above.
                </div>
            </div>
        `;
        if (window.lucide) lucide.createIcons();
        return;
    }

    // Loader
    box.innerHTML = `
        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%; padding: 20px;">
            <div class="sankey-spinner" style="margin-bottom: 8px;"></div>
            <span style="font-size: 11px; color: var(--text-muted);">AI Analyst is studying the JSE notice...</span>
        </div>
    `;

    try {
        const prompt = `You are an expert South African financial analyst. Please summarize the following JSE SENS announcement in 3-5 concise, high-impact bullet points focusing on the key takeaways (like distribution amount, schedule dates, type of announcement, and potential yield implications). SENS Title: ${story.title}. Content: ${story.content}. Return ONLY the clean markdown list of bullets without introductory or trailing conversational text.`;

        const response = await fetch(`https://generativelanguage.googleapis.com/v1/models/gemini-3.6-flash:generateContent?key=${apiKey}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }]
            })
        });

        if (!response.ok) throw new Error(`Gemini API Error: ${response.status}`);
        const data = await response.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!text) throw new Error("Empty response received from Gemini.");

        box.innerHTML = `
            <div style="width: 100%; text-align: left;">
                <h5 style="margin: 0 0 10px 0; font-size: 12px; font-weight: 700; color: var(--text-primary); border-bottom: 1px solid var(--border-color); padding-bottom: 4px;">
                    ${story.title}
                </h5>
                <div style="font-size: 11px; line-height: 1.5; color: var(--text-secondary);">
                    ${formatMarkdown(text)}
                </div>
                <div>${moneywebBtnHtml}</div>
            </div>
        `;
        if (window.lucide) lucide.createIcons();
    } catch (err) {
        console.error("AI Notice Summary Error:", err);
        box.innerHTML = `
            <div style="text-align: center; color: var(--text-muted); padding: 10px;">
                <i data-lucide="alert-triangle" style="width: 16px; height: 16px; color: #ef4444; margin-bottom: 4px;"></i>
                <p style="font-size: 11px; margin: 0;">AI Summary failed: ${err.message}. Showing fallback.</p>
                <button type="button" class="register-trigger-btn" onclick='window.retryNoticeSummary(${JSON.stringify(story)})' style="margin-top: 8px; font-size: 9px; padding: 4px 8px;">Retry</button>
            </div>
        `;
        if (window.lucide) lucide.createIcons();
    }
}

window.retryNoticeSummary = function(story) {
    summarizeNotice(story);
};

function getAllPortfolios() {
    if (typeof window !== 'undefined' && Array.isArray(window.portfolios) && window.portfolios.length > 0) {
        return window.portfolios;
    }
    if (state && Array.isArray(state.portfolios) && state.portfolios.length > 0) {
        return state.portfolios;
    }
    return [
        {
            id: "aggressive",
            name: "Aggressive Portfolio",
            tagline: "Capital Maximiser",
            risk: "High",
            description: "Optimised for maximum wealth compounding. Concentrates capital in the highest-growth global equity sectors — tech, US large cap, Nasdaq 100, and emerging India — with a tactical gold allocation for volatility dampening. Designed for investors seeking peak long-term returns.",
            rationale: "Built for aggressive investors with a multi-decade horizon who can tolerate severe short-term drawdowns. Anchored by Sygnia 4IR Tech (30%) and S&P 500 (25%) for dominant US and disruptive-tech exposure, supplemented by Nasdaq 100 (15%) and MSCI India (10%) for additional growth vectors. Satrix Industrial (10%) adds JSE blue-chip exposure, while gold bullion (10%) provides a non-correlated safe haven that historically rallies during equity stress.",
            allocations: { "SYG4IR": 30, "SYG500": 25, "STXNDQ": 15, "STXNDA": 10, "STXIND": 10, "GLD": 10 }
        },
        {
            id: "growth",
            name: "Growth Portfolio",
            tagline: "Wealth Accumulator",
            risk: "Medium-High",
            description: "A classic balanced equity portfolio combining domestic JSE leaders with global developed blue chips. Allocates a small satellite portion to safe-haven gold to dampen broad market equity drawdowns.",
            rationale: "The Growth portfolio strikes a healthy equilibrium between local and international equity markets. Anchored by the Satrix Top 40 and MSCI World Feeder, it captures core corporate earnings globally and locally. A 10% allocation to physically backed Gold (GLD) provides an excellent negative correlation during equity corrections, enhancing the portfolio's overall Sharpe ratio.",
            allocations: { "STXWDM": 35, "STX40": 30, "SYG500": 15, "STXDIV": 10, "GLD": 10 }
        },
        {
            id: "stable",
            name: "Stable Portfolio",
            tagline: "Capital Preserver",
            risk: "Low-Medium",
            description: "Emphasizes capital preservation, income safety, and purchasing-power defense. Balanced heavily toward high-yielding SA government bonds, inflation-linked assets, cash, and global sovereigns to shield against Rand shocks.",
            rationale: "Perfect for pre-retirement planning or capital storage. The portfolio prioritizes stable fixed-income assets. South African Government Bonds (STXGVI) provide high nominal interest yields (9%+), while Inflation-Linked Bonds (STXILB) protect purchasing power against rising local consumer prices (CPI). A substantial cash buffer (STXTRA) eliminates capital risk.",
            allocations: { "STXGVI": 25, "STXTRA": 25, "STXILB": 20, "STXGOV": 15, "STX40": 10, "GLD": 5 }
        },
        {
            id: "income",
            name: "Income Generating",
            tagline: "Dividend Machine",
            risk: "Medium",
            description: "Specially formulated to maximize regular, liquid payouts. Spreads capital across high-yield JSE dividend equities, high-yielding local property trusts (REITs), sovereign bonds, and high-interest cash.",
            rationale: "Tailored for post-retirement investors or income-focused individuals requiring steady cash distributions. By targeting Satrix Property (REITs paying high rental yields), Satrix Dividend Plus (JSE's top 30 dividend-yielding stocks), and local sovereign bonds, this portfolio generates a blended yield exceeding 8% per annum.",
            allocations: { "STXDIV": 30, "STXPRO": 25, "STXGVI": 25, "STXTRA": 15, "SYGP": 5 }
        }
    ];
}

function getInstantPortfolioAnalysisHtml(pId, tickers, allocations, pName) {
    const allPortfolios = getAllPortfolios();
    const etfDataset = (typeof window !== 'undefined' && window.etfs) || (typeof etfs !== 'undefined' ? etfs : []);

    // 1. Predefined standard model portfolios (aggressive, growth, stable, income)
    if (pId === "aggressive" || pId === "growth" || pId === "stable" || pId === "income") {
        const portfolio = allPortfolios.find(p => p.id === pId);
        if (portfolio) {
            return `
                <div style="font-size: 12px; line-height: 1.6; color: var(--text-secondary);">
                    <p style="margin-top: 0; margin-bottom: 10px; font-weight: 600; color: var(--text-primary);">
                        ${portfolio.description}
                    </p>
                    <div style="background: rgba(0, 242, 254, 0.03); border: 1px solid rgba(0, 242, 254, 0.15); border-radius: 6px; padding: 12px; margin-bottom: 12px;">
                        <div style="font-size: 11px; font-weight: 700; color: var(--accent); text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 6px; display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="shield-check" style="width: 13px; height: 13px; color: var(--accent);"></i> Strategic Core &amp; Investment Rationale
                        </div>
                        <p style="margin: 0; font-size: 11.5px; color: var(--text-primary); line-height: 1.55;">
                            ${portfolio.rationale}
                        </p>
                    </div>
                    <div style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center;">
                        <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Constituents:</span>
                        ${Object.entries(portfolio.allocations || {}).map(([t, w]) => `<span style="font-size: 10.5px; font-weight: 700; color: var(--accent); background: rgba(0, 242, 254, 0.08); border: 1px solid rgba(0, 242, 254, 0.2); padding: 2px 8px; border-radius: 4px;">${t} (${w}%)</span>`).join('')}
                    </div>
                </div>
            `;
        }
    }

    // 2. DYNAMIC CUSTOM BUILDER PORTFOLIO ANALYSIS
    const activeAlloc = allocations || (typeof window !== 'undefined' && window.customAllocations) || (state && state.customAllocations) || {};
    const activeTickers = Object.keys(activeAlloc).filter(t => (activeAlloc[t] || 0) > 0);

    if (activeTickers.length === 0) {
        return `
            <div style="font-size: 12px; line-height: 1.6; color: var(--text-secondary); padding: 10px 0;">
                <p style="margin: 0; color: var(--text-muted);">Structure your custom ETF allocations above to dynamically compile your real-time Strategic Investment Rationale and asset class breakdown.</p>
            </div>
        `;
    }

    // Classify selected constituents into asset categories and calculate weighted exposures
    let globalEquityPct = 0;
    let saEquityPct = 0;
    let propertyPct = 0;
    let fixedIncomePct = 0;
    let commodityPct = 0;

    let globalList = [];
    let saList = [];
    let propertyList = [];
    let bondList = [];
    let commodityList = [];

    let totalWeight = 0;
    let weightedYield = 0;
    let weightedTer = 0;

    activeTickers.forEach(t => {
        const w = Number(activeAlloc[t]) || 0;
        totalWeight += w;
        const meta = etfDataset.find(e => e.ticker === t) || {};
        const cat = (meta.category || "").toLowerCase();
        const assetCls = (meta.assetClass || "").toLowerCase();

        weightedYield += ((meta.yield || 0) * (w / 100));
        weightedTer += ((meta.ter || 0.3) * (w / 100));

        if (assetCls.includes("commodit") || cat.includes("commodit") || t === "GLD" || t === "NGPLT" || t === "ETFPLD" || t === "ETFRHO") {
            commodityPct += w;
            commodityList.push(`${t} (${w}%)`);
        } else if (assetCls.includes("bond") || assetCls.includes("fixed") || assetCls.includes("cash") || cat.includes("bond") || cat.includes("fixed") || cat.includes("cash") || t.startsWith("STXGVI") || t.startsWith("STXILB") || t.startsWith("STXTRA") || t.startsWith("ETFBND") || t.startsWith("STXGOV") || t.startsWith("NFTRCI")) {
            fixedIncomePct += w;
            bondList.push(`${t} (${w}%)`);
        } else if (assetCls.includes("property") || assetCls.includes("real estate") || cat.includes("property") || t === "CSPROP" || t === "STXPRO" || t === "SYGP") {
            propertyPct += w;
            propertyList.push(`${t} (${w}%)`);
        } else if (cat.includes("global") || cat.includes("us ") || cat.includes("world") || cat.includes("tech") || cat.includes("nasdaq") || cat.includes("europe") || cat.includes("asia") || ["STXWDM", "SYG500", "STXNDQ", "STXNDA", "SYG4IR", "SYGEMF", "27FGMF", "ETFEMA", "STXEMG", "GLODIV", "SYGEU", "STXJPN"].includes(t)) {
            globalEquityPct += w;
            globalList.push(`${t} (${w}%)`);
        } else {
            saEquityPct += w;
            saList.push(`${t} (${w}%)`);
        }
    });

    // Build synthesized headline summary
    let headlineSummary = "";
    if (globalEquityPct >= 60) {
        headlineSummary = `Growth-oriented portfolio concentrating <strong>${globalEquityPct}%</strong> in global equity leaders (${globalList.join(', ')}) with tactical local exposure for currency hedging and aggressive wealth compounding.`;
    } else if (saEquityPct >= 60) {
        headlineSummary = `South African domestic equity strategy allocating <strong>${saEquityPct}%</strong> to JSE leaders (${saList.join(', ')}) targeting core corporate earnings and local dividend income.`;
    } else if (propertyPct + fixedIncomePct >= 50) {
        headlineSummary = `Defensive income strategy balancing <strong>${propertyPct}%</strong> in high-yielding property trusts and <strong>${fixedIncomePct}%</strong> in sovereign bonds/cash to deliver resilient monthly distributions and capital preservation.`;
    } else {
        headlineSummary = `Diversified multi-asset custom allocation blending <strong>${globalEquityPct}%</strong> global equity, <strong>${saEquityPct}%</strong> domestic equity${propertyPct > 0 ? `, <strong>${propertyPct}%</strong> property` : ''}${fixedIncomePct > 0 ? `, <strong>${fixedIncomePct}%</strong> bonds/cash` : ''}${commodityPct > 0 ? `, and <strong>${commodityPct}%</strong> commodities` : ''}.`;
    }

    // Build customized Strategic Core & Investment Rationale text
    let rationaleParagraph = `This portfolio is structurally designed for targeted risk-adjusted performance. `;
    if (globalEquityPct > 0) {
        rationaleParagraph += `The ${globalEquityPct}% offshore allocation (${globalList.join(', ')}) captures high-margin international corporate earnings while safeguarding against Rand (ZAR) currency depreciations. `;
    }
    if (saEquityPct > 0) {
        rationaleParagraph += `Domestic JSE exposure (${saList.join(', ')}) provides attractively valued local equities and dividend compounding. `;
    }
    if (propertyPct > 0) {
        rationaleParagraph += `Real Estate allocation (${propertyList.join(', ')}) injects direct rental yield flow. `;
    }
    if (fixedIncomePct > 0) {
        rationaleParagraph += `Fixed income and cash (${bondList.join(', ')}) significantly dampen portfolio drawdown volatility and guarantee liquidity. `;
    }
    if (commodityPct > 0) {
        rationaleParagraph += `Commodity hedging (${commodityList.join(', ')}) offers a non-correlated safe-haven store of value during global market dislocations. `;
    }

    return `
        <div style="font-size: 12px; line-height: 1.6; color: var(--text-secondary);">
            <p style="margin-top: 0; margin-bottom: 12px; font-weight: 500; color: var(--text-primary);">
                ${headlineSummary}
            </p>
            <div style="background: rgba(0, 242, 254, 0.03); border: 1px solid rgba(0, 242, 254, 0.15); border-radius: 8px; padding: 12px 14px; margin-bottom: 12px;">
                <div style="font-size: 11px; font-weight: 700; color: var(--accent); text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 6px; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="shield-check" style="width: 13px; height: 13px; color: var(--accent);"></i> Strategic Core &amp; Investment Rationale
                </div>
                <p style="margin: 0; font-size: 11.5px; color: var(--text-primary); line-height: 1.55;">
                    ${rationaleParagraph}
                </p>
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center;">
                <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Constituents:</span>
                ${activeTickers.map(t => {
                    const w = activeAlloc[t];
                    return `<span style="font-size: 10.5px; font-weight: 700; color: var(--accent); background: rgba(0, 242, 254, 0.08); border: 1px solid rgba(0, 242, 254, 0.2); padding: 2px 8px; border-radius: 4px;">${t} (${w}%)</span>`;
                }).join('')}
            </div>
        </div>
    `;
}

async function generateAiPortfolioRationale(force = false) {
    const activeId = (typeof window !== 'undefined' && window.activePortfolioId) || (state && state.activePortfolioId) || "custom";
    if (state) state.activePortfolioId = activeId;

    if (activeId === "ai") return;
    const analysisBoxes = document.querySelectorAll(".sens-ai-portfolio-analysis-box, #sens-ai-portfolio-analysis");
    const refreshAiBtns = document.querySelectorAll(".btn-refresh-sens-ai-trigger, #btn-refresh-sens-ai");
    if (!analysisBoxes || analysisBoxes.length === 0) return;

    function setContent(html) {
        analysisBoxes.forEach(box => {
            box.innerHTML = html;
        });
        if (typeof window !== 'undefined' && window.lucide) {
            window.lucide.createIcons();
        }
    }

    function setBtnDisplay(displayStyle) {
        refreshAiBtns.forEach(btn => {
            btn.style.display = displayStyle;
        });
    }

    let tickers = [];
    let portfolioName = "Custom Portfolio";
    let allocationsText = "";
    let allocationsObj = {};

    if (activeId === "custom" || activeId === "custom-builder" || activeId.startsWith("slot-")) {
        allocationsObj = (typeof window !== 'undefined' && window.customAllocations) || (state && state.customAllocations) || {};
        tickers = Object.keys(allocationsObj).filter(t => (allocationsObj[t] || 0) > 0);
        portfolioName = (typeof window !== 'undefined' && window.customPortfolioName)
            || (state && state.guestPortfolioName)
            || "Custom Builder Portfolio";
        allocationsText = Object.entries(allocationsObj)
            .filter(([t, w]) => (w || 0) > 0)
            .map(([t, w]) => `${t} (${w}%)`)
            .join(", ");
    } else {
        const portfoliosList = getAllPortfolios();
        const portfolio = portfoliosList.find(p => p.id === activeId);
        if (portfolio) {
            allocationsObj = portfolio.allocations || {};
            tickers = Object.keys(allocationsObj);
            portfolioName = portfolio.name;
            allocationsText = Object.entries(allocationsObj)
                .map(([t, w]) => `${t} (${w}%)`)
                .join(", ");
        }
    }

    if (tickers.length === 0) {
        setContent("<p style='color: var(--text-muted);'>Select or structure a portfolio above to view its dynamically compiled AI Strategic Investment Rationale.</p>");
        setBtnDisplay("none");
        return;
    }

    setBtnDisplay("inline-flex");

    // Populate IMMEDIATELY from outset using predefined structured rationale
    const instantHtml = getInstantPortfolioAnalysisHtml(activeId, tickers, allocationsObj, portfolioName);
    setContent(instantHtml);

    const apiKey = localStorage.getItem("gemini_api_key");
    if (!apiKey) {
        return;
    }

    const cacheKey = `rationale_${activeId}_${allocationsText.replace(/[^a-zA-Z0-9]/g, "")}`;
    if (force) {
        sessionStorage.removeItem(cacheKey);
    }
    const cached = sessionStorage.getItem(cacheKey);
    if (cached && !force) {
        setContent(cached);
        return;
    }

    // If force re-analysis was explicitly clicked, show spinner during API fetch
    if (force) {
        setContent(`
            <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 20px; color: var(--text-muted);">
                <div class="sankey-spinner" style="margin-bottom: 8px;"></div>
                <span style="font-size: 11px;">Compiling Generative AI Strategic Rationale with Gemini...</span>
            </div>
        `);
    }

    try {
        const prompt = `You are a premier wealth and investment portfolio manager. Write a highly professional, concise 2-paragraph strategic investment rationale for a portfolio named '${portfolioName}' with JSE ETF allocations: ${allocationsText}. Analyze the allocation mix, specific diversification benefits across asset classes (equities vs fixed income vs commodities/currency hedges), and why this is structurally sound for South African investors. Format with clean HTML paragraphs, highlight key metrics in bold, and return only the HTML body content.`;

        const response = await fetch(`https://generativelanguage.googleapis.com/v1/models/gemini-3.6-flash:generateContent?key=${apiKey}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }]
            })
        });

        if (!response.ok) throw new Error(`Gemini API Error: ${response.status}`);
        const data = await response.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!text) throw new Error("Empty response received from Gemini.");

        const formattedHtml = formatMarkdown(text);
        sessionStorage.setItem(cacheKey, formattedHtml);
        setContent(formattedHtml);
    } catch (err) {
        console.warn("AI Portfolio Rationale fallback notice:", err);
    }
}

/**
 * Interactive Re-Analyze Portfolio button click handler with visual feedback
 */
function handleReAnalyzePortfolioClick(btn) {
    if (!btn || btn.classList.contains("is-analyzing")) return;
    btn.classList.add("is-analyzing");

    const originalHtml = btn.innerHTML;
    const originalBg = btn.style.background;
    const originalBorder = btn.style.borderColor;
    const originalColor = btn.style.color;
    const originalBoxShadow = btn.style.boxShadow;

    // 1. Loading / Analyzing State
    btn.innerHTML = `<i data-lucide="loader-2" class="spin-icon" style="width: 11px; height: 11px; animation: spin 0.8s linear infinite; display: inline-block;"></i> Re-Analyzing...`;
    btn.style.background = "rgba(0, 242, 254, 0.25)";
    btn.style.borderColor = "var(--accent)";
    btn.style.color = "var(--accent)";
    btn.style.boxShadow = "0 0 10px rgba(0, 242, 254, 0.4)";
    if (typeof window !== 'undefined' && window.lucide) window.lucide.createIcons();

    // 2. Trigger Re-Analysis
    generateAiPortfolioRationale(true).finally(() => {
        setTimeout(() => {
            // 3. Success Feedback State
            btn.innerHTML = `<i data-lucide="check-circle" style="width: 11px; height: 11px; color: #10b981; display: inline-block;"></i> Analysis Updated!`;
            btn.style.background = "rgba(16, 185, 129, 0.18)";
            btn.style.borderColor = "#10b981";
            btn.style.color = "#10b981";
            btn.style.boxShadow = "0 0 12px rgba(16, 185, 129, 0.35)";
            if (typeof window !== 'undefined' && window.lucide) window.lucide.createIcons();

            // 4. Smoothly revert back to default after 1.8s
            setTimeout(() => {
                btn.innerHTML = `<i data-lucide="refresh-cw" style="width: 11px; height: 11px; display: inline-block;"></i> Re-Analyze Portfolio`;
                btn.style.background = originalBg || "";
                btn.style.borderColor = originalBorder || "";
                btn.style.color = originalColor || "";
                btn.style.boxShadow = originalBoxShadow || "";
                btn.classList.remove("is-analyzing");
                if (typeof window !== 'undefined' && window.lucide) window.lucide.createIcons();
            }, 1800);
        }, 500);
    });
}

// Global click event listener for Re-Analyze buttons
if (typeof document !== 'undefined') {
    document.addEventListener("click", (e) => {
        const btn = e.target.closest(".btn-refresh-sens-ai-trigger, #btn-refresh-sens-ai");
        if (btn) {
            e.preventDefault();
            handleReAnalyzePortfolioClick(btn);
        }
    });
}

if (typeof window !== 'undefined') {
    window.generateAiPortfolioRationale = generateAiPortfolioRationale;
    window.handleReAnalyzePortfolioClick = handleReAnalyzePortfolioClick;
    window.getInstantPortfolioAnalysisHtml = getInstantPortfolioAnalysisHtml;
}

function formatMarkdown(text) {
    if (!text) return "";
    let html = text.trim();
    
    html = html.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");
    
    const lines = html.split("\n");
    let inList = false;
    const formattedLines = lines.map(line => {
        const cleaned = line.trim();
        if (cleaned.startsWith("* ") || cleaned.startsWith("- ")) {
            let item = cleaned.slice(2);
            if (!inList) {
                inList = true;
                return `<ul style="margin: 6px 0 6px 14px; padding: 0; list-style-type: disc; display: flex; flex-direction: column; gap: 4px;"><li>${item}</li>`;
            }
            return `<li>${item}</li>`;
        } else {
            if (inList) {
                inList = false;
                return `</ul>\n<p style="margin: 6px 0;">${cleaned}</p>`;
            }
            if (cleaned === "") return "";
            return `<p style="margin: 6px 0;">${cleaned}</p>`;
        }
    });
    
    if (inList) {
        formattedLines.push("</ul>");
    }
    
    return formattedLines.join("\n").replace(/<p style="margin: 6px 0;"><\/p>/g, "");
}



export {
    renderSensFeedPanel,
    updateSensAlertsBadge,
    initSensFeedModule,
    renderUsdZar12mChart,
    switchMacroBenchmarkMode,
    renderTop10Report,
    exportSensFeedCsv
};
