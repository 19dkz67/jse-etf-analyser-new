/**
 * js/modules/portfolioCaptureStudio.js
 * Innovative Multi-Mode Portfolio & TFSA Capture Studio + Instant Visual Portfolio Selector Ribbon.
 *
 * 4 Frictionless Capture Modes:
 *   1. Smart Paste  — Natural-language ticker weights, ZAR amounts, or units @ price with live parsing
 *   2. Broker CSV   — Drag-and-drop or paste EasyEquities / SatrixNOW / 10X / generic CSV statements
 *   3. Blueprints & Basket — Curated SA Tax Wrapper Archetypes (TFSA / Reg 28 / Discretionary) + visual ETF picker
 *   4. Clone / Fork — Duplicate any existing portfolio into a new Client or Tax Wrapper (e.g. STD -> TFSA)
 *
 * Also renders a 1-click Portfolio Quick-Selector Ribbon (`renderPortfolioQuickStrip`) for Tracker, TFSA,
 * Portfolio P&L, and Command Centre so users never fight a broken dropdown.
 */

import { state, saveCustomAllocations } from "../core/state.js";
import {
    ACCOUNT_WRAPPERS,
    DEFAULT_SELF_CLIENT_ID,
    listClients,
    createClient,
    createClientPortfolio,
    queryPortfolioBook,
    computeClientTfsaCompliance
} from "../core/clientBookEngine.js";
import {
    SA_PORTFOLIO_BLUEPRINTS,
    parseSmartPortfolioText,
    parseBrokerCsvText,
    normalizeAllocationsTo100,
    evaluateCaptureCompliance
} from "../core/portfolioCaptureParser.js";
import {
    formatZar,
    formatZarCompact,
    syncUnifiedPortfolioSelection,
    getActiveUnifiedPortfolioKey,
    openPortfolioSwitcherModal
} from "../core/uxSystem.js";

function esc(v) {
    return String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function getEtfUniverse() {
    if (state && Array.isArray(state.etfs) && state.etfs.length > 0) return state.etfs;
    if (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0) return window.etfs;
    if (typeof window !== "undefined" && typeof window.getAllCanonicalEtfs === "function") return window.getAllCanonicalEtfs();
    return [];
}

// ─── STUDIO MODAL STATE ──────────────────────────────────────────────────────

const _studio = {
    mode: "smart",          // "smart" | "csv" | "blueprint" | "clone"
    clientId: DEFAULT_SELF_CLIENT_ID,
    showQuickClient: false,
    name: "",
    wrapper: "tfsa",        // "tfsa" | "standard" | "ra_reg28" | "endowment" | "trust"
    aumZar: 46000,
    fyTfsaZar: 46000,
    lifetimeTfsaZar: 46000,
    smartText: "SYGWD 55%, SYG500 35%, STXEMG 10%",
    csvText: "",
    csvFileName: "",
    basketSearch: "",
    allocations: { SYGWD: 55, SYG500: 35, STXEMG: 10 },
    cloneSourceKey: "",
    banner: null
};

export function openPortfolioCaptureStudio(options = {}) {
    if (typeof document === "undefined") return;
    const defWrapper = options.defaultWrapper && ACCOUNT_WRAPPERS[options.defaultWrapper]
        ? options.defaultWrapper
        : "tfsa";
    _studio.wrapper = defWrapper;
    _studio.mode = options.initialMode || "smart";
    _studio.clientId = options.defaultClientId || DEFAULT_SELF_CLIENT_ID;
    _studio.showQuickClient = false;
    _studio.banner = null;
    _studio.name = options.defaultName || (defWrapper === "tfsa" ? "My 2026 Offshore TFSA" : (defWrapper === "ra_reg28" ? "Reg 28 Retirement Core" : "Core Discretionary Basket"));

    if (defWrapper === "tfsa") {
        _studio.aumZar = 46000;
        _studio.fyTfsaZar = 46000;
        _studio.lifetimeTfsaZar = 46000;
        _studio.allocations = { SYGWD: 55, SYG500: 35, STXEMG: 10 };
        _studio.smartText = "SYGWD 55%, SYG500 35%, STXEMG 10%";
    } else if (defWrapper === "ra_reg28") {
        _studio.aumZar = 500000;
        _studio.fyTfsaZar = 0;
        _studio.lifetimeTfsaZar = 0;
        _studio.allocations = { STX40: 30, SYGWD: 35, STXGVI: 25, GLD: 10 };
        _studio.smartText = "STX40 30%, SYGWD 35%, STXGVI 25%, GLD 10%";
    } else {
        _studio.aumZar = 250000;
        _studio.fyTfsaZar = 0;
        _studio.lifetimeTfsaZar = 0;
        _studio.allocations = { STXWDM: 45, SYG500: 25, STX40: 20, GLD: 10 };
        _studio.smartText = "STXWDM 45%, SYG500 25%, STX40 20%, GLD 10%";
    }

    let overlay = document.getElementById("ux-capture-studio-overlay");
    if (!overlay) {
        overlay = document.createElement("div");
        overlay.id = "ux-capture-studio-overlay";
        overlay.className = "ux-shortcuts-overlay";
        document.body.appendChild(overlay);
        overlay.addEventListener("click", (e) => {
            if (e.target === overlay) closePortfolioCaptureStudio();
        });
    }

    overlay.classList.remove("hide");
    overlay.style.display = "flex";
    renderCaptureStudioModal();
}

export function closePortfolioCaptureStudio() {
    if (typeof document === "undefined") return;
    const overlay = document.getElementById("ux-capture-studio-overlay");
    if (overlay) {
        overlay.classList.add("hide");
        overlay.style.display = "none";
    }
}

function renderComplianceStripHtml(compliance, clients) {
    const client = clients.find(c => c.clientId === _studio.clientId) || clients[0];
    if (_studio.wrapper === "tfsa" && compliance.tfsaCheck) {
        const chk = compliance.tfsaCheck;
        const pctUsed = Math.min(100, Math.round(((chk.projectedFyZar || 0) / 46000) * 100));
        const barCol = !chk.allowed ? "#e55661" : (pctUsed >= 85 ? "#f59e0b" : "#2ec282");
        return `
            <div class="pcs-compliance-box ${chk.allowed ? "ok" : "err"}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                    <strong style="font-size:11.5px;color:${chk.allowed ? "#2ec282" : "#e55661"};">
                        ${chk.allowed ? "✓ SARS TFSA Cap Check Passed" : "⚠ SARS 40% Penalty Risk"} — ${esc(client?.name || "Client")}
                    </strong>
                    <span style="font-size:11px;color:var(--text-secondary);">
                        Projected FY: <strong>${formatZar(chk.projectedFyZar, 0)}</strong> / R46,000 · Lifetime: <strong>${formatZar(chk.projectedLifetimeZar, 0)}</strong> / R500,000
                    </span>
                </div>
                <div class="cb-bar-track" style="margin-top:6px;height:6px;">
                    <div class="cb-bar-fill" style="width:${pctUsed}%;background:${barCol};"></div>
                </div>
                <div style="font-size:11px;color:${chk.allowed ? "var(--text-muted)" : "#fca5a5"};margin-top:5px;">
                    ${esc(chk.reason)}
                </div>
            </div>
        `;
    }

    if (_studio.wrapper === "ra_reg28") {
        const hasWarn = compliance.reg28Warnings.length > 0;
        return `
            <div class="pcs-compliance-box ${hasWarn ? "err" : "ok"}">
                <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                    <strong style="font-size:11.5px;color:${hasWarn ? "#e55661" : "#e2bc69"};">
                        ${hasWarn ? "⚠ Regulation 28 Limit Exceeded" : "✓ Regulation 28 Compliant Allocation"}
                    </strong>
                    <span style="font-size:11px;color:var(--text-secondary);">
                        Equity: <strong>${compliance.equityPct}%</strong> (≤75%) · Offshore: <strong>${compliance.offshorePct}%</strong> (≤45%) · Property: <strong>${compliance.propertyPct}%</strong> (≤25%)
                    </span>
                </div>
                ${hasWarn ? `<div style="font-size:11px;color:#fca5a5;margin-top:4px;">${compliance.reg28Warnings.map(esc).join(" ")}</div>` : ""}
            </div>
        `;
    }

    return `
        <div class="pcs-compliance-box neutral">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;font-size:11.5px;">
                <span style="color:var(--text-secondary);">Est. Weighted TER: <strong style="color:var(--text-primary);">${compliance.weightedTer.toFixed(2)}%</strong> · Est. Yield: <strong style="color:#2ec282;">${compliance.weightedYield.toFixed(2)}%</strong></span>
                <span style="color:var(--text-muted);">Offshore: ${compliance.offshorePct}% · Equity: ${compliance.equityPct}%</span>
            </div>
        </div>
    `;
}

function renderCaptureStudioModal() {
    const overlay = document.getElementById("ux-capture-studio-overlay");
    if (!overlay) return;

    const clients = listClients();
    if (!clients.some(c => c.clientId === _studio.clientId) && clients.length > 0) {
        _studio.clientId = clients[0].clientId;
    }

    const etfUniverse = getEtfUniverse();
    const normAlloc = normalizeAllocationsTo100(_studio.allocations);
    const allocEntries = Object.entries(normAlloc);
    const allocSum = Math.round(allocEntries.reduce((s, [, w]) => s + Number(w || 0), 0));

    const compliance = evaluateCaptureCompliance({
        wrapper: _studio.wrapper,
        allocations: normAlloc,
        clientId: _studio.clientId,
        fyContributionZar: _studio.wrapper === "tfsa" ? _studio.fyTfsaZar : 0,
        etfUniverse
    });

    const bookAll = queryPortfolioBook({ page: 1, pageSize: 100 });
    const filteredEtfs = etfUniverse
        .filter(e => {
            if (!e || !e.ticker) return false;
            const q = _studio.basketSearch.trim().toLowerCase();
            if (!q) return true;
            return `${e.ticker} ${e.name || ""} ${e.assetClass || ""}`.toLowerCase().includes(q);
        })
        .slice(0, 12);

    const modeTabsHtml = [
        { id: "smart", label: "⚡ Smart Paste", desc: "Type or paste weights, R amounts, or units" },
        { id: "csv", label: "📄 Broker CSV", desc: "EasyEquities / SatrixNOW / 10X import" },
        { id: "blueprint", label: "🎯 Blueprints & Basket", desc: "SA TFSA / Reg 28 templates & visual picker" },
        { id: "clone", label: "🧬 Clone / Fork", desc: "Duplicate any existing portfolio or TFSA" }
    ].map(m => `
        <button type="button" class="pcs-mode-tab ${_studio.mode === m.id ? "active" : ""}" data-pcs-mode="${m.id}">
            <span class="pcs-mode-title">${m.label}</span>
            <span class="pcs-mode-sub">${m.desc}</span>
        </button>
    `).join("");

    let modeBodyHtml = "";
    if (_studio.mode === "smart") {
        const parsed = parseSmartPortfolioText(_studio.smartText, etfUniverse);
        modeBodyHtml = `
            <div class="pcs-mode-panel">
                <label class="pcs-label" for="pcs-smart-textarea">Paste ETFs with %, Rand amounts, or Units @ Price:</label>
                <textarea id="pcs-smart-textarea" class="pcs-textarea" rows="3" placeholder="Examples:&#10;STX40 40%, SYG500 35%, STXGVI 15%, GLD 10%&#10;R25000 SYGWD, R21000 SYG500&#10;120 STX40 @ R109.50, 200 STXDIV @ R2.95">${esc(_studio.smartText)}</textarea>
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
                    <span style="font-size:10.5px;color:var(--text-muted);align-self:center;">Try sample:</span>
                    <button type="button" class="ux-sw-chip pcs-sample-btn" data-sample="R25000 SYGWD, R15000 SYG500, R6000 STXEMG" data-wrap="tfsa">R46k TFSA Split</button>
                    <button type="button" class="ux-sw-chip pcs-sample-btn" data-sample="120 STX40 @ R109.50, 80 SYG500 @ R128.90, 500 STXDIV @ R2.95" data-wrap="standard">Units @ Price</button>
                    <button type="button" class="ux-sw-chip pcs-sample-btn" data-sample="STX40 30%, SYGWD 35%, STXGVI 25%, GLD 10%" data-wrap="ra_reg28">Reg 28 Balanced</button>
                </div>
                ${parsed.warnings?.length ? `<div style="margin-top:8px;font-size:11px;color:#fbbf24;">${parsed.warnings.map(esc).join(" ")}</div>` : ""}
                ${parsed.inferredAumZar > 0 ? `<div style="margin-top:6px;font-size:11px;color:#2ec282;font-weight:700;">Auto-detected Portfolio Capital: ${formatZar(parsed.inferredAumZar, 0)} (applied to AUM${_studio.wrapper === "tfsa" ? " & TFSA FY" : ""})</div>` : ""}
            </div>
        `;
    } else if (_studio.mode === "csv") {
        modeBodyHtml = `
            <div class="pcs-mode-panel">
                <div id="pcs-csv-dropzone" class="pcs-dropzone">
                    <div style="font-size:13px;font-weight:700;color:var(--text-primary);">Drop EasyEquities, SatrixNOW, 10X, or Broker CSV here</div>
                    <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">Auto-detects Ticker/Code, Units/Qty, Price, Market Value, or Weight % columns</div>
                    <div style="margin-top:10px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
                        <label class="ux-related-pill" style="cursor:pointer;">
                            Choose .CSV File
                            <input type="file" id="pcs-csv-file" accept=".csv,.txt" style="display:none;">
                        </label>
                        <button type="button" class="ux-related-pill" id="pcs-csv-load-sample">Load Sample EasyEquities TFSA CSV</button>
                    </div>
                    ${_studio.csvFileName ? `<div style="margin-top:6px;font-size:11px;color:#2ec282;font-weight:700;">Loaded: ${esc(_studio.csvFileName)}</div>` : ""}
                </div>
                <textarea id="pcs-csv-textarea" class="pcs-textarea" rows="3" style="margin-top:8px;" placeholder="Or paste CSV rows directly:&#10;Ticker,Units,Price,Market Value&#10;SYGWD,310,82.30,25513&#10;SYG500,159,128.90,20495">${esc(_studio.csvText)}</textarea>
            </div>
        `;
    } else if (_studio.mode === "blueprint") {
        modeBodyHtml = `
            <div class="pcs-mode-panel">
                <div class="pcs-label">1. One-Click South African Wrapper Archetypes:</div>
                <div class="pcs-blueprint-grid">
                    ${SA_PORTFOLIO_BLUEPRINTS.map(bp => `
                        <button type="button" class="pcs-bp-card" data-bp-id="${bp.id}">
                            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                                <strong style="font-size:12px;color:var(--text-primary);text-align:left;">${esc(bp.name)}</strong>
                                <span class="ux-wrapper-badge" style="border-color:${ACCOUNT_WRAPPERS[bp.wrapper]?.badgeColor || "#d4a84b"};color:${ACCOUNT_WRAPPERS[bp.wrapper]?.badgeColor || "#d4a84b"};">${esc(ACCOUNT_WRAPPERS[bp.wrapper]?.short || bp.wrapper)}</span>
                            </div>
                            <div style="font-size:10.5px;color:var(--text-muted);text-align:left;margin-top:3px;">${esc(bp.tagline)}</div>
                            <div style="font-size:10.5px;color:var(--accent);font-weight:700;text-align:left;margin-top:5px;">
                                ${Object.entries(bp.allocations).map(([t, w]) => `${t} ${w}%`).join(" · ")}
                            </div>
                        </button>
                    `).join("")}
                </div>
                <div class="pcs-label" style="margin-top:12px;">2. Add Any JSE ETF to Basket:</div>
                <input type="text" id="pcs-basket-search" class="pcs-input" value="${esc(_studio.basketSearch)}" placeholder="Search JSE ETFs by ticker or name (e.g. STX40, SYG500, STXDIV, GLD)...">
                <div class="pcs-etf-chip-pool">
                    ${filteredEtfs.map(e => {
                        const inBasket = Object.prototype.hasOwnProperty.call(_studio.allocations, e.ticker);
                        return `<button type="button" class="ux-sw-chip ${inBasket ? "active" : ""}" data-add-ticker="${esc(e.ticker)}">${inBasket ? "✓ " : "+ "}${esc(e.ticker)} <span style="opacity:0.7;">${esc((e.name || "").slice(0, 18))}</span></button>`;
                    }).join("")}
                </div>
            </div>
        `;
    } else if (_studio.mode === "clone") {
        modeBodyHtml = `
            <div class="pcs-mode-panel">
                <div class="pcs-label">Select any existing Client, TFSA, or Model portfolio to clone into a new account/wrapper:</div>
                <div class="pcs-clone-list">
                    ${bookAll.items.slice(0, 16).map(item => `
                        <button type="button" class="pcs-clone-row ${_studio.cloneSourceKey === item.key ? "active" : ""}" data-clone-key="${esc(item.key)}">
                            <div>
                                <div style="font-weight:700;font-size:12px;color:var(--text-primary);">${esc(item.name)}</div>
                                <div style="font-size:10.5px;color:var(--text-muted);">${esc(item.clientName)} (${esc(item.clientRef)}) · ${item.tickers.slice(0, 5).join(", ")}</div>
                            </div>
                            <span class="ux-wrapper-badge" style="border-color:${item.wrapperMeta?.badgeColor || "#38bdf8"};color:${item.wrapperMeta?.badgeColor || "#38bdf8"};">${esc(item.wrapperMeta?.short || item.wrapper)}</span>
                        </button>
                    `).join("")}
                </div>
            </div>
        `;
    }

    overlay.innerHTML = `
        <div class="pcs-modal" role="dialog" aria-modal="true" aria-label="Portfolio & TFSA Capture Studio">
            <div class="pcs-header">
                <div>
                    <div style="font-size:10px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:var(--accent);">Portfolio &amp; TFSA Capture Studio</div>
                    <h3 style="margin:2px 0 0;font-size:16.5px;font-weight:800;color:var(--text-primary);">Capture Any JSE Portfolio or Tax-Free Account in Seconds</h3>
                </div>
                <button type="button" class="ux-shortcuts-close" id="pcs-close-btn" aria-label="Close Capture Studio">&times;</button>
            </div>

            ${_studio.banner ? `
                <div style="margin:0 18px 10px;padding:8px 12px;border-radius:8px;font-size:12px;font-weight:600;background:${_studio.banner.type === "error" ? "rgba(229, 86, 97,0.14)" : "rgba(46, 194, 130,0.14)"};border:1px solid ${_studio.banner.type === "error" ? "rgba(229, 86, 97,0.4)" : "rgba(46, 194, 130,0.4)"};color:${_studio.banner.type === "error" ? "#fca5a5" : "#2ec282"};">
                    ${esc(_studio.banner.text)}
                </div>
            ` : ""}

            <div class="pcs-body">
                <!-- Step 1: Account Identity & Tax Wrapper -->
                <div class="pcs-identity-grid">
                    <div>
                        <div style="display:flex;justify-content:space-between;align-items:center;">
                            <label class="pcs-label" for="pcs-client-select">Client / Household</label>
                            <button type="button" id="pcs-toggle-quick-client" style="background:none;border:none;color:var(--accent);font-size:10.5px;font-weight:700;cursor:pointer;padding:0;">${_studio.showQuickClient ? "Cancel" : "+ New Client"}</button>
                        </div>
                        ${_studio.showQuickClient ? `
                            <div style="display:flex;gap:6px;">
                                <input type="text" id="pcs-quick-client-name" class="pcs-input" placeholder="e.g. L. Botha" style="flex:1;">
                                <button type="button" id="pcs-quick-client-save" class="pcs-btn-accent" style="padding:6px 10px;">Add</button>
                            </div>
                        ` : `
                            <select id="pcs-client-select" class="pcs-input">
                                ${clients.map(c => `<option value="${esc(c.clientId)}" ${_studio.clientId === c.clientId ? "selected" : ""}>${esc(c.name)} (${esc(c.refCode)})</option>`).join("")}
                            </select>
                        `}
                    </div>
                    <div>
                        <label class="pcs-label" for="pcs-portfolio-name">Portfolio Name</label>
                        <input type="text" id="pcs-portfolio-name" class="pcs-input" value="${esc(_studio.name)}" placeholder="e.g. Offshore S&P 500 TFSA">
                    </div>
                    <div>
                        <label class="pcs-label" for="pcs-aum-input">Capital / AUM (ZAR)</label>
                        <input type="number" id="pcs-aum-input" class="pcs-input" min="0" step="1000" value="${Number(_studio.aumZar || 0)}">
                    </div>
                </div>

                <!-- Wrapper Pill Selector -->
                <div class="pcs-wrapper-row">
                    <span class="pcs-label" style="margin:0;">Account Wrapper:</span>
                    ${Object.values(ACCOUNT_WRAPPERS).filter(w => w.id !== "model").map(w => `
                        <button type="button" class="pcs-wrapper-pill ${_studio.wrapper === w.id ? "active" : ""}" data-pcs-wrapper="${w.id}" style="--wcol:${w.badgeColor};">
                            ${w.id === "tfsa" ? "🛡️ " : (w.id === "ra_reg28" ? "🏛️ " : "💼 ")}${esc(w.label)}
                        </button>
                    `).join("")}
                </div>

                ${_studio.wrapper === "tfsa" ? `
                    <div class="pcs-tfsa-row">
                        <div style="flex:1;min-width:190px;">
                            <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:4px;">
                                <span style="color:#2ec282;font-weight:700;">Current SA Tax-Year TFSA Contribution</span>
                                <strong style="color:var(--text-primary);">${formatZar(_studio.fyTfsaZar, 0)} / R46,000</strong>
                            </div>
                            <input type="range" id="pcs-tfsa-fy-slider" min="0" max="46000" step="500" value="${Math.min(46000, Number(_studio.fyTfsaZar || 0))}" style="width:100%;accent-color:#2ec282;">
                        </div>
                        <div style="width:130px;">
                            <label class="pcs-label" for="pcs-tfsa-fy-num">FY Used (R)</label>
                            <input type="number" id="pcs-tfsa-fy-num" class="pcs-input" min="0" max="500000" step="500" value="${Number(_studio.fyTfsaZar || 0)}">
                        </div>
                        <div style="width:140px;">
                            <label class="pcs-label" for="pcs-tfsa-life-num">Lifetime Used (R)</label>
                            <input type="number" id="pcs-tfsa-life-num" class="pcs-input" min="0" max="500000" step="1000" value="${Number(_studio.lifetimeTfsaZar || _studio.fyTfsaZar || 0)}">
                        </div>
                    </div>
                ` : ""}

                <!-- Capture Method Tabs -->
                <div class="pcs-mode-tabs">${modeTabsHtml}</div>
                ${modeBodyHtml}

                <!-- Live Holdings & Weight Preview -->
                <div class="pcs-preview-box">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:6px;">
                        <span style="font-size:11.5px;font-weight:800;color:var(--text-primary);">
                            Captured Basket Preview (${allocEntries.length} ETF${allocEntries.length === 1 ? "" : "s"} · ${allocSum}% Total)
                        </span>
                        <div style="display:flex;gap:6px;">
                            <button type="button" class="ux-related-pill" id="pcs-equal-weight-btn">Equal Weight</button>
                            <button type="button" class="ux-related-pill" id="pcs-auto-balance-btn">Auto-Balance 100%</button>
                        </div>
                    </div>
                    <div class="pcs-alloc-rows">
                        ${allocEntries.length > 0 ? allocEntries.map(([tk, w]) => `
                            <div class="pcs-alloc-row">
                                <span class="pcs-alloc-tk">${esc(tk)}</span>
                                <input type="range" class="pcs-alloc-slider" data-tk="${esc(tk)}" min="1" max="100" step="1" value="${Math.round(w)}">
                                <input type="number" class="pcs-alloc-num" data-tk="${esc(tk)}" min="0" max="100" step="1" value="${Math.round(w)}">%
                                <button type="button" class="pcs-alloc-rm" data-rm-tk="${esc(tk)}" title="Remove ${esc(tk)}">&times;</button>
                            </div>
                        `).join("") : `<div style="font-size:11.5px;color:var(--text-muted);padding:8px 0;">Add at least one ETF above to build this portfolio.</div>`}
                    </div>
                </div>

                ${renderComplianceStripHtml(compliance, clients)}
            </div>

            <div class="pcs-footer">
                <span style="font-size:11px;color:var(--text-muted);">
                    Saved directly into your unified Client Book &amp; synced across Tracker, TFSA, P&amp;L, and Command Centre.
                </span>
                <div style="display:flex;gap:8px;align-items:center;">
                    <button type="button" class="ux-related-pill" id="pcs-cancel-btn">Cancel</button>
                    <button type="button" class="pcs-btn-save" id="pcs-save-btn">
                        ✓ Save &amp; Activate ${esc(ACCOUNT_WRAPPERS[_studio.wrapper]?.short || "Portfolio")}
                    </button>
                </div>
            </div>
        </div>
    `;

    bindCaptureStudioEvents(overlay, etfUniverse, bookAll);
}

function bindCaptureStudioEvents(overlay, etfUniverse, bookAll) {
    overlay.querySelector("#pcs-close-btn")?.addEventListener("click", closePortfolioCaptureStudio);
    overlay.querySelector("#pcs-cancel-btn")?.addEventListener("click", closePortfolioCaptureStudio);

    overlay.querySelector("#pcs-toggle-quick-client")?.addEventListener("click", () => {
        _studio.showQuickClient = !_studio.showQuickClient;
        renderCaptureStudioModal();
    });
    overlay.querySelector("#pcs-quick-client-save")?.addEventListener("click", () => {
        const name = overlay.querySelector("#pcs-quick-client-name")?.value || "";
        try {
            const c = createClient({ name });
            _studio.clientId = c.clientId;
            _studio.showQuickClient = false;
            _studio.banner = { type: "success", text: `Added client "${c.name}" (${c.refCode}).` };
            renderCaptureStudioModal();
        } catch (err) {
            _studio.banner = { type: "error", text: err.message };
            renderCaptureStudioModal();
        }
    });

    overlay.querySelector("#pcs-client-select")?.addEventListener("change", (e) => {
        _studio.clientId = e.target.value;
        renderCaptureStudioModal();
    });
    overlay.querySelector("#pcs-portfolio-name")?.addEventListener("input", (e) => {
        _studio.name = e.target.value;
    });
    overlay.querySelector("#pcs-aum-input")?.addEventListener("input", (e) => {
        _studio.aumZar = Math.max(0, Number(e.target.value) || 0);
    });

    overlay.querySelectorAll("[data-pcs-wrapper]").forEach(btn => {
        btn.addEventListener("click", () => {
            const nextWrap = btn.dataset.pcsWrapper;
            _studio.wrapper = nextWrap;
            if (nextWrap === "tfsa" && _studio.fyTfsaZar === 0) {
                _studio.fyTfsaZar = Math.min(46000, _studio.aumZar || 46000);
                _studio.lifetimeTfsaZar = Math.max(_studio.lifetimeTfsaZar, _studio.fyTfsaZar);
            }
            renderCaptureStudioModal();
        });
    });

    overlay.querySelector("#pcs-tfsa-fy-slider")?.addEventListener("input", (e) => {
        const v = Number(e.target.value) || 0;
        _studio.fyTfsaZar = v;
        if (_studio.lifetimeTfsaZar < v) _studio.lifetimeTfsaZar = v;
        if (_studio.aumZar === 0 || _studio.aumZar <= 46000) _studio.aumZar = v;
        renderCaptureStudioModal();
    });
    overlay.querySelector("#pcs-tfsa-fy-num")?.addEventListener("change", (e) => {
        const v = Math.max(0, Number(e.target.value) || 0);
        _studio.fyTfsaZar = v;
        if (_studio.lifetimeTfsaZar < v) _studio.lifetimeTfsaZar = v;
        renderCaptureStudioModal();
    });
    overlay.querySelector("#pcs-tfsa-life-num")?.addEventListener("change", (e) => {
        _studio.lifetimeTfsaZar = Math.max(_studio.fyTfsaZar, Number(e.target.value) || 0);
        renderCaptureStudioModal();
    });

    overlay.querySelectorAll("[data-pcs-mode]").forEach(btn => {
        btn.addEventListener("click", () => {
            _studio.mode = btn.dataset.pcsMode;
            _studio.banner = null;
            renderCaptureStudioModal();
        });
    });

    // Mode 1: Smart Paste
    const smartTa = overlay.querySelector("#pcs-smart-textarea");
    if (smartTa) {
        smartTa.addEventListener("input", (e) => {
            _studio.smartText = e.target.value;
            const parsed = parseSmartPortfolioText(_studio.smartText, etfUniverse);
            if (parsed.ok) {
                _studio.allocations = { ...parsed.allocations };
                if (parsed.inferredAumZar > 0) {
                    _studio.aumZar = parsed.inferredAumZar;
                    if (_studio.wrapper === "tfsa") {
                        _studio.fyTfsaZar = Math.min(parsed.inferredAumZar, 46000);
                        _studio.lifetimeTfsaZar = Math.max(_studio.lifetimeTfsaZar, _studio.fyTfsaZar);
                    }
                }
            }
        });
        smartTa.addEventListener("blur", () => renderCaptureStudioModal());
    }
    overlay.querySelectorAll(".pcs-sample-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            _studio.smartText = btn.dataset.sample || "";
            if (btn.dataset.wrap && ACCOUNT_WRAPPERS[btn.dataset.wrap]) _studio.wrapper = btn.dataset.wrap;
            const parsed = parseSmartPortfolioText(_studio.smartText, etfUniverse);
            if (parsed.ok) {
                _studio.allocations = { ...parsed.allocations };
                if (parsed.inferredAumZar > 0) {
                    _studio.aumZar = parsed.inferredAumZar;
                    if (_studio.wrapper === "tfsa") {
                        _studio.fyTfsaZar = parsed.inferredAumZar;
                        _studio.lifetimeTfsaZar = Math.max(_studio.lifetimeTfsaZar, parsed.inferredAumZar);
                    }
                }
            }
            renderCaptureStudioModal();
        });
    });

    // Mode 2: CSV
    const applyCsvText = (txt, fileName = "") => {
        _studio.csvText = txt;
        if (fileName) _studio.csvFileName = fileName;
        const parsed = parseBrokerCsvText(txt, etfUniverse);
        if (parsed.ok) {
            _studio.allocations = { ...parsed.allocations };
            if (parsed.inferredAumZar > 0) {
                _studio.aumZar = parsed.inferredAumZar;
                if (_studio.wrapper === "tfsa") {
                    _studio.fyTfsaZar = Math.min(parsed.inferredAumZar, 46000);
                    _studio.lifetimeTfsaZar = Math.max(_studio.lifetimeTfsaZar, _studio.fyTfsaZar);
                }
            }
            _studio.banner = { type: "success", text: `Imported ${parsed.items.length} ETFs from CSV (${formatZar(parsed.inferredAumZar, 0)} detected).` };
        } else {
            _studio.banner = { type: "error", text: parsed.warnings[0] || "Could not parse CSV." };
        }
        renderCaptureStudioModal();
    };

    const csvFile = overlay.querySelector("#pcs-csv-file");
    if (csvFile) {
        csvFile.addEventListener("change", (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => applyCsvText(String(reader.result || ""), file.name);
            reader.readAsText(file);
        });
    }
    const dropzone = overlay.querySelector("#pcs-csv-dropzone");
    if (dropzone) {
        dropzone.addEventListener("dragover", (e) => { e.preventDefault(); dropzone.classList.add("drag-over"); });
        dropzone.addEventListener("dragleave", () => dropzone.classList.remove("drag-over"));
        dropzone.addEventListener("drop", (e) => {
            e.preventDefault();
            dropzone.classList.remove("drag-over");
            const file = e.dataTransfer?.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => applyCsvText(String(reader.result || ""), file.name);
            reader.readAsText(file);
        });
    }
    overlay.querySelector("#pcs-csv-load-sample")?.addEventListener("click", () => {
        const sample = `Ticker,Units,Price,Market Value\nSYGWD,260,82.32,21403.20\nSYG500,145,128.98,18702.10\nSTXEMG,70,84.20,5894.00`;
        _studio.wrapper = "tfsa";
        _studio.name = "EasyEquities TFSA Import";
        applyCsvText(sample, "easyequities_tfsa_sample.csv");
    });
    overlay.querySelector("#pcs-csv-textarea")?.addEventListener("blur", (e) => {
        const val = e.target.value.trim();
        if (val && val !== _studio.csvText) applyCsvText(val);
    });

    // Mode 3: Blueprints & Visual Basket
    overlay.querySelectorAll("[data-bp-id]").forEach(btn => {
        btn.addEventListener("click", () => {
            const bp = SA_PORTFOLIO_BLUEPRINTS.find(x => x.id === btn.dataset.bpId);
            if (!bp) return;
            _studio.name = bp.name;
            _studio.wrapper = bp.wrapper;
            _studio.aumZar = bp.suggestedAumZar;
            _studio.fyTfsaZar = bp.suggestedFyTfsaZar;
            _studio.lifetimeTfsaZar = bp.suggestedFyTfsaZar;
            _studio.allocations = { ...bp.allocations };
            _studio.banner = { type: "success", text: `Loaded "${bp.name}" blueprint (${bp.badge}).` };
            renderCaptureStudioModal();
        });
    });
    overlay.querySelector("#pcs-basket-search")?.addEventListener("input", (e) => {
        _studio.basketSearch = e.target.value;
        renderCaptureStudioModal();
        const inp = overlay.querySelector("#pcs-basket-search");
        if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    });
    overlay.querySelectorAll("[data-add-ticker]").forEach(btn => {
        btn.addEventListener("click", () => {
            const tk = btn.dataset.addTicker;
            if (!tk) return;
            if (Object.prototype.hasOwnProperty.call(_studio.allocations, tk)) {
                delete _studio.allocations[tk];
            } else {
                _studio.allocations[tk] = 15;
            }
            _studio.allocations = normalizeAllocationsTo100(_studio.allocations);
            renderCaptureStudioModal();
        });
    });

    // Mode 4: Clone / Fork
    overlay.querySelectorAll("[data-clone-key]").forEach(btn => {
        btn.addEventListener("click", () => {
            const item = bookAll.items.find(x => x.key === btn.dataset.cloneKey);
            if (!item) return;
            _studio.cloneSourceKey = item.key;
            _studio.name = `${item.name} (${_studio.wrapper === "tfsa" ? "TFSA Copy" : "Clone"})`;
            _studio.allocations = normalizeAllocationsTo100(item.allocations || { STX40: 50, SYG500: 50 });
            if (item.aumZar > 0) _studio.aumZar = item.aumZar;
            _studio.banner = { type: "success", text: `Cloned ${Object.keys(_studio.allocations).length} ETFs from "${item.name}". Pick target Client/Wrapper and save.` };
            renderCaptureStudioModal();
        });
    });

    // Basket Preview Weight Controls
    overlay.querySelector("#pcs-equal-weight-btn")?.addEventListener("click", () => {
        const keys = Object.keys(_studio.allocations);
        if (keys.length === 0) return;
        const eq = {};
        keys.forEach(k => { eq[k] = 1; });
        _studio.allocations = normalizeAllocationsTo100(eq);
        renderCaptureStudioModal();
    });
    overlay.querySelector("#pcs-auto-balance-btn")?.addEventListener("click", () => {
        _studio.allocations = normalizeAllocationsTo100(_studio.allocations);
        renderCaptureStudioModal();
    });
    overlay.querySelectorAll(".pcs-alloc-slider").forEach(sl => {
        sl.addEventListener("change", (e) => {
            const tk = sl.dataset.tk;
            _studio.allocations[tk] = Math.max(1, Number(e.target.value) || 1);
            _studio.allocations = normalizeAllocationsTo100(_studio.allocations);
            renderCaptureStudioModal();
        });
    });
    overlay.querySelectorAll(".pcs-alloc-num").forEach(inp => {
        inp.addEventListener("change", (e) => {
            const tk = inp.dataset.tk;
            _studio.allocations[tk] = Math.max(1, Number(e.target.value) || 1);
            _studio.allocations = normalizeAllocationsTo100(_studio.allocations);
            renderCaptureStudioModal();
        });
    });
    overlay.querySelectorAll(".pcs-alloc-rm").forEach(btn => {
        btn.addEventListener("click", () => {
            const tk = btn.dataset.rmTk;
            delete _studio.allocations[tk];
            _studio.allocations = normalizeAllocationsTo100(_studio.allocations);
            renderCaptureStudioModal();
        });
    });

    // Save & Activate
    overlay.querySelector("#pcs-save-btn")?.addEventListener("click", () => {
        // Re-sync smart text if user didn't blur before clicking Save
        if (_studio.mode === "smart" && _studio.smartText.trim()) {
            const p = parseSmartPortfolioText(_studio.smartText, etfUniverse);
            if (p.ok) _studio.allocations = { ...p.allocations };
        }
        const finalAlloc = normalizeAllocationsTo100(_studio.allocations);
        if (Object.keys(finalAlloc).length === 0) {
            _studio.banner = { type: "error", text: "Please capture at least one JSE ETF before saving." };
            renderCaptureStudioModal();
            return;
        }
        const cleanName = String(_studio.name || "").trim() || `${ACCOUNT_WRAPPERS[_studio.wrapper]?.label || "Custom"} Portfolio`;
        try {
            const rec = createClientPortfolio({
                clientId: _studio.clientId,
                name: cleanName,
                wrapper: _studio.wrapper,
                allocations: finalAlloc,
                aumZar: _studio.aumZar,
                fyTfsaContributedZar: _studio.wrapper === "tfsa" ? _studio.fyTfsaZar : 0,
                lifetimeTfsaContributedZar: _studio.wrapper === "tfsa" ? Math.max(_studio.fyTfsaZar, _studio.lifetimeTfsaZar) : 0
            });

            // Also mirror into state.userPortfolios for legacy views when belonging to Self Household
            if (rec.clientId === DEFAULT_SELF_CLIENT_ID) {
                if (!Array.isArray(state.userPortfolios)) state.userPortfolios = [];
                const mirror = {
                    portfolio_id: rec.portfolioId,
                    id: rec.portfolioId,
                    portfolio_name: rec.name,
                    name: rec.name,
                    wrapper: rec.wrapper,
                    is_tfsa: rec.wrapper === "tfsa",
                    account_type: rec.wrapper === "tfsa" ? "TFSA" : "STANDARD",
                    allocations: { ...rec.allocations },
                    initial_capital: rec.aumZar,
                    aumZar: rec.aumZar,
                    fyTfsaContributedZar: rec.fyTfsaContributedZar,
                    lifetimeTfsaContributedZar: rec.lifetimeTfsaContributedZar,
                    source: "clientbook"
                };
                if (!state.userPortfolios.some(p => String(p.portfolio_id || p.id) === rec.portfolioId)) {
                    state.userPortfolios.unshift(mirror);
                    try { localStorage.setItem("jse_etf_user_portfolios", JSON.stringify(state.userPortfolios)); } catch (_) {}
                }
            }

            state.customAllocations = { ...rec.allocations };
            saveCustomAllocations({ ...rec.allocations });

            closePortfolioCaptureStudio();
            syncUnifiedPortfolioSelection(`clientbook:${rec.portfolioId}`);

            if (typeof window !== "undefined") {
                if (typeof window.updatePortfolioSwitcherUI === "function") window.updatePortfolioSwitcherUI();
                if (typeof window.renderClientBookDirectory === "function") window.renderClientBookDirectory("client-book-directory-root");
                if (typeof window.renderMultiClientTfsaDashboard === "function") window.renderMultiClientTfsaDashboard("multi-client-tfsa-root");
                if (typeof window.showTrackerToast === "function") {
                    window.showTrackerToast(`Captured & activated "${rec.name}" (${ACCOUNT_WRAPPERS[rec.wrapper]?.label})`, "success");
                }
            }
        } catch (err) {
            _studio.banner = { type: "error", text: err.message };
            renderCaptureStudioModal();
        }
    });
}

// ─── INSTANT 1-CLICK PORTFOLIO QUICK-SELECTOR RIBBON ─────────────────────────

/**
 * Renders a visual, 1-click portfolio chip strip with inline "+ Capture" and "Search All (Alt+P)"
 * triggers — eliminates fighting cramped <select> dropdowns across Tracker, TFSA, P&L, and Command Centre.
 */
export function buildPortfolioQuickStripHtml({
    wrapperFilter = "all",   // "all" | "tfsa" | "standard"
    activePortfolioId = "",
    stripId = "pcs-quick-strip"
} = {}) {
    const book = queryPortfolioBook({
        wrapper: wrapperFilter === "tfsa" ? "tfsa" : "all",
        page: 1,
        pageSize: 12
    });
    const activeUnifiedKey = getActiveUnifiedPortfolioKey();
    const activeIdStr = String(activePortfolioId || "");

    const pillsHtml = book.items.slice(0, 8).map(item => {
        const isAct = item.key === activeUnifiedKey || String(item.id) === activeIdStr;
        const bColor = item.wrapperMeta?.badgeColor || "#38bdf8";
        const isTfsa = item.wrapper === "tfsa";
        return `
            <button type="button"
                    class="pcs-quick-pill ${isAct ? "active" : ""}"
                    data-pcs-select-key="${esc(item.key)}"
                    data-pcs-select-id="${esc(item.id)}"
                    style="--pcol:${bColor};"
                    title="${esc(item.clientName)} (${esc(item.clientRef)}) · ${item.tickerCount} ETFs${item.aumZar ? ` · ${formatZarCompact(item.aumZar)}` : ""}">
                <span class="pcs-qp-dot" style="background:${bColor};"></span>
                <span class="pcs-qp-name">${esc(item.name)}</span>
                <span class="pcs-qp-tag">${isTfsa ? "TFSA" : esc(item.wrapperMeta?.short || "STD")}</span>
            </button>
        `;
    }).join("");

    const tfsaComp = wrapperFilter === "tfsa" ? computeClientTfsaCompliance() : null;
    const labelText = wrapperFilter === "tfsa"
        ? `Quick-Select TFSA (${book.totalCount} accounts · ${tfsaComp ? tfsaComp.summary.breachCount : 0} breach alert):`
        : `Quick-Select Portfolio (${book.totalCount} total):`;

    return `
        <div class="pcs-quick-strip" id="${esc(stripId)}" data-wrapper-filter="${esc(wrapperFilter)}">
            <div class="pcs-qs-meta">${labelText}</div>
            <div class="pcs-qs-pills">
                ${pillsHtml}
                <button type="button" class="pcs-qs-action-btn" data-pcs-open-switcher="${esc(wrapperFilter === "tfsa" ? "tfsa" : "all")}">
                    🔍 All (${book.totalCount})
                </button>
                <button type="button" class="pcs-qs-capture-btn" data-pcs-open-capture="${esc(wrapperFilter === "tfsa" ? "tfsa" : "standard")}">
                    ⚡ + Capture ${wrapperFilter === "tfsa" ? "TFSA" : "Portfolio"}
                </button>
            </div>
        </div>
    `;
}

export function bindPortfolioQuickStripEvents(rootEl, { onSelectId = null } = {}) {
    if (!rootEl) return;
    rootEl.querySelectorAll("[data-pcs-select-key]").forEach(btn => {
        btn.addEventListener("click", () => {
            const key = btn.dataset.pcsSelectKey;
            const id = btn.dataset.pcsSelectId;
            syncUnifiedPortfolioSelection(key);
            if (typeof onSelectId === "function" && id) {
                onSelectId(id, key);
            }
        });
    });
    rootEl.querySelectorAll("[data-pcs-open-switcher]").forEach(btn => {
        btn.addEventListener("click", () => {
            openPortfolioSwitcherModal(btn.dataset.pcsOpenSwitcher || "all");
        });
    });
    rootEl.querySelectorAll("[data-pcs-open-capture]").forEach(btn => {
        btn.addEventListener("click", () => {
            openPortfolioCaptureStudio({ defaultWrapper: btn.dataset.pcsOpenCapture || "tfsa" });
        });
    });
}

if (typeof window !== "undefined") {
    window.openPortfolioCaptureStudio = openPortfolioCaptureStudio;
    window.closePortfolioCaptureStudio = closePortfolioCaptureStudio;
}
