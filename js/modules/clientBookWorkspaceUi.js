/**
 * js/modules/clientBookWorkspaceUi.js
 * Renders:
 *   1. Client Book & Unlimited Portfolio Directory Grid (paginated, searchable, zero dropdowns)
 *   2. Multi-Client SARS TFSA Compliance Dashboard (client-level R46k/yr & R500k lifetime roll-up,
 *      exception-first filters, expandable per-client TFSA accounts, & combined cap simulator)
 */

import {
    ACCOUNT_WRAPPERS,
    listClients,
    createClient,
    createClientPortfolio,
    updateClientExternalTfsa,
    togglePinPortfolioKey,
    isPortfolioDeletable,
    queryPortfolioBook,
    computeClientTfsaCompliance,
    validateClientTfsaContribution
} from "../core/clientBookEngine.js";
import {
    formatZar,
    formatZarCompact,
    syncUnifiedPortfolioSelection,
    getActiveUnifiedPortfolioKey,
    openPortfolioSwitcherModal,
    commitPortfolioDuplicate,
    commitPortfolioDelete
} from "../core/uxSystem.js";

const _bookUiState = {
    search: "",
    wrapper: "all",
    pinnedOnly: false,
    statusFilter: "all",
    sortBy: "client",
    sortDir: "asc",
    page: 1,
    pageSize: 10,
    showCreateForm: false,
    confirmDeleteKey: null,
    banner: null
};

const _tfsaUiState = {
    search: "",
    statusFilter: "all", // all | breach | near_cap | unused_fy | compliant
    expandedClientIds: new Set(),
    simClientId: "",
    simAmountZar: 10000,
    simResult: null,
    showAddForm: false,
    banner: null
};

function esc(v) {
    return String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

// ─── 1. CLIENT BOOK & UNLIMITED PORTFOLIO DIRECTORY GRID ─────────────────────

export function renderClientBookDirectory(containerId = "client-book-directory-root") {
    if (typeof document === "undefined") return;
    const root = document.getElementById(containerId);
    if (!root) return;

    const res = queryPortfolioBook({
        search: _bookUiState.search,
        wrapper: _bookUiState.wrapper,
        pinnedOnly: _bookUiState.pinnedOnly,
        statusFilter: _bookUiState.statusFilter,
        sortBy: _bookUiState.sortBy,
        sortDir: _bookUiState.sortDir,
        page: _bookUiState.page,
        pageSize: _bookUiState.pageSize
    });
    const activeKey = getActiveUnifiedPortfolioKey();
    const clients = listClients();
    const unassignedClients = Array.isArray(res.unassignedClients) ? res.unassignedClients : [];

    root.innerHTML = `
        <div class="cb-workspace-card glass-box" id="client-book-directory-card">
            <div style="display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-bottom:14px;">
                <div>
                    <div style="font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:var(--accent);">
                        Client Book &amp; Unlimited Portfolio Vault
                    </div>
                    <h3 style="margin:3px 0 3px 0;font-size:16px;font-weight:800;color:var(--text-primary);">
                        Manage Unlimited Client Portfolios &amp; Tax Wrappers
                    </h3>
                    <p style="margin:0;font-size:12px;color:var(--text-muted);">
                        Search, filter, paginate, and lock any Client &rsaquo; Portfolio into the global workspace without dropdown limits.
                    </p>
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button type="button" class="ux-related-pill" id="cb-btn-open-switcher">
                        <i data-lucide="search" style="width:12px;height:12px;"></i> Quick Switcher (Alt+P)
                    </button>
                    <button type="button" class="ux-related-pill" id="cb-btn-goto-tfsa" style="border-color:rgba(46, 194, 130,0.45);color:#2ec282;">
                        <i data-lucide="shield-check" style="width:12px;height:12px;"></i> Multi-Client TFSA Audit
                    </button>
                    <button type="button" class="pcs-qs-capture-btn" id="cb-btn-open-capture-studio">
                        ⚡ Smart Capture Studio
                    </button>
                    <button type="button" id="cb-btn-toggle-create" style="padding:5px 12px;border-radius:999px;border:none;background:var(--accent);color:#0b0d11;font-size:11.5px;font-weight:800;cursor:pointer;">
                        ${_bookUiState.showCreateForm ? "Close Form" : "+ New Client / Portfolio"}
                    </button>
                </div>
            </div>

            ${_bookUiState.banner ? `
                <div style="margin-bottom:12px;padding:9px 12px;border-radius:8px;font-size:12px;font-weight:600;background:${_bookUiState.banner.type === "error" ? "rgba(229, 86, 97,0.12)" : "rgba(46, 194, 130,0.12)"};border:1px solid ${_bookUiState.banner.type === "error" ? "rgba(229, 86, 97,0.4)" : "rgba(46, 194, 130,0.4)"};color:${_bookUiState.banner.type === "error" ? "#e55661" : "#2ec282"};">
                    ${esc(_bookUiState.banner.text)}
                </div>
            ` : ""}

            <!-- Summary KPI Strip -->
            <div class="cb-kpi-grid">
                <div class="cb-kpi-box">
                    <div class="cb-kpi-label">Clients / Households</div>
                    <div class="cb-kpi-val">${res.summary.totalClients}</div>
                </div>
                <div class="cb-kpi-box">
                    <div class="cb-kpi-label">Total Portfolios</div>
                    <div class="cb-kpi-val">${res.summary.totalPortfolios}</div>
                </div>
                <div class="cb-kpi-box">
                    <div class="cb-kpi-label">TFSA Accounts</div>
                    <div class="cb-kpi-val" style="color:#2ec282;">${res.summary.totalTfsaPortfolios}</div>
                </div>
                <div class="cb-kpi-box">
                    <div class="cb-kpi-label">Tracked Client AUM</div>
                    <div class="cb-kpi-val" style="color:var(--accent);">${formatZarCompact(res.summary.totalAumZar)}</div>
                </div>
                <div class="cb-kpi-box">
                    <div class="cb-kpi-label">Compliance / Drift Alerts</div>
                    <div class="cb-kpi-val" style="color:${(res.summary.breachCount + res.summary.driftAlertCount) > 0 ? "#e55661" : "#2ec282"};">
                        ${res.summary.breachCount} TFSA · ${res.summary.driftAlertCount} Drift
                    </div>
                </div>
            </div>

            ${_bookUiState.showCreateForm ? `
                <div style="margin-bottom:14px;padding:14px;border-radius:10px;border:1px solid rgba(212,168,75,0.35);background:var(--bg-card);display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;">
                    <div>
                        <div style="font-size:11px;font-weight:800;color:var(--accent);text-transform:uppercase;margin-bottom:8px;">1. Add New Client (Taxpayer)</div>
                        <div style="display:flex;flex-direction:column;gap:7px;">
                            <input type="text" id="cb-new-client-name" placeholder="Client full name (e.g. M. Pillay)" style="padding:7px 10px;border-radius:7px;border:1px solid var(--border-color);background:var(--bg-panel);color:var(--text-primary);font-size:12px;">
                            <div style="display:flex;gap:6px;">
                                <input type="text" id="cb-new-client-ref" placeholder="Ref (e.g. CL-104)" style="flex:1;padding:7px 10px;border-radius:7px;border:1px solid var(--border-color);background:var(--bg-panel);color:var(--text-primary);font-size:12px;">
                                <input type="number" id="cb-new-client-ext-fy" placeholder="External FY TFSA (R)" min="0" style="flex:1;padding:7px 10px;border-radius:7px;border:1px solid var(--border-color);background:var(--bg-panel);color:var(--text-primary);font-size:12px;">
                            </div>
                            <button type="button" id="cb-submit-new-client" style="padding:7px 12px;border-radius:7px;border:1px solid var(--accent);background:rgba(212,168,75,0.16);color:var(--text-primary);font-size:12px;font-weight:700;cursor:pointer;">Create Client Record</button>
                        </div>
                    </div>
                    <div>
                        <div style="font-size:11px;font-weight:800;color:#2ec282;text-transform:uppercase;margin-bottom:8px;">2. Add Portfolio / TFSA for Client</div>
                        <div style="display:flex;flex-direction:column;gap:7px;">
                            <select id="cb-new-port-client" style="padding:7px 10px;border-radius:7px;border:1px solid var(--border-color);background:var(--bg-panel);color:var(--text-primary);font-size:12px;">
                                ${clients.map(c => `<option value="${esc(c.clientId)}">${esc(c.name)} (${esc(c.refCode)})</option>`).join("")}
                            </select>
                            <div style="display:flex;gap:6px;">
                                <input type="text" id="cb-new-port-name" placeholder="Portfolio name (e.g. Offshore TFSA)" style="flex:1.4;padding:7px 10px;border-radius:7px;border:1px solid var(--border-color);background:var(--bg-panel);color:var(--text-primary);font-size:12px;">
                                <select id="cb-new-port-wrapper" style="flex:1;padding:7px 10px;border-radius:7px;border:1px solid var(--border-color);background:var(--bg-panel);color:var(--text-primary);font-size:12px;">
                                    <option value="tfsa">TFSA</option>
                                    <option value="standard">Discretionary</option>
                                    <option value="ra_reg28">RA / Reg 28</option>
                                    <option value="endowment">Endowment</option>
                                    <option value="trust">Trust / Entity</option>
                                </select>
                            </div>
                            <div style="display:flex;gap:6px;">
                                <input type="number" id="cb-new-port-aum" placeholder="Initial AUM (ZAR)" min="0" style="flex:1;padding:7px 10px;border-radius:7px;border:1px solid var(--border-color);background:var(--bg-panel);color:var(--text-primary);font-size:12px;">
                                <input type="number" id="cb-new-port-fy" placeholder="FY TFSA Used (ZAR)" min="0" style="flex:1;padding:7px 10px;border-radius:7px;border:1px solid var(--border-color);background:var(--bg-panel);color:var(--text-primary);font-size:12px;">
                            </div>
                            <button type="button" id="cb-submit-new-port" style="padding:7px 12px;border-radius:7px;border:none;background:#2ec282;color:#0b0d11;font-size:12px;font-weight:800;cursor:pointer;">Create Client Portfolio</button>
                        </div>
                    </div>
                </div>
            ` : ""}

            <!-- Search & Faceted Filters -->
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
                <input type="text" id="cb-search-input" value="${esc(_bookUiState.search)}" placeholder="Filter by client name, #CL ref, portfolio, or ETF ticker..." style="flex:1 1 240px;max-width:380px;padding:7px 11px;border-radius:8px;border:1px solid var(--border-color);background:var(--bg-card);color:var(--text-primary);font-size:12px;">
                <div style="display:flex;flex-wrap:wrap;gap:6px;" id="cb-filter-chips">
                    ${[
                        { id: "all", label: "All" },
                        { id: "pinned", label: "Pinned ★" },
                        { id: "tfsa", label: "TFSA" },
                        { id: "standard", label: "Discretionary" },
                        { id: "ra_reg28", label: "RA / Reg 28" },
                        { id: "model", label: "Master Models" },
                        { id: "drift", label: "Drift >= 4%" }
                    ].map(c => {
                        const isAct = (c.id === "pinned" && _bookUiState.pinnedOnly)
                            || (c.id === "drift" && _bookUiState.statusFilter === "drift")
                            || (["all", "tfsa", "standard", "ra_reg28", "model"].includes(c.id) && !_bookUiState.pinnedOnly && _bookUiState.statusFilter === "all" && _bookUiState.wrapper === c.id);
                        return `<button type="button" class="ux-sw-chip ${isAct ? "active" : ""}" data-cb-chip="${c.id}">${c.label}</button>`;
                    }).join("")}
                </div>
            </div>

            <!-- Paginated Data Grid -->
            <div class="cb-table-wrap">
                <table class="cb-table">
                    <thead>
                        <tr>
                            <th>Pin</th>
                            <th>Client (#Ref)</th>
                            <th>Portfolio</th>
                            <th>Wrapper</th>
                            <th style="text-align:right;">AUM (ZAR)</th>
                            <th style="text-align:right;">Drift</th>
                            <th>Client TFSA Cap Status</th>
                            <th style="text-align:right;">Workspace Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${(res.items.length > 0 || unassignedClients.length > 0) ? [
                            ...unassignedClients.map(c => `
                                <tr style="background:rgba(212,168,75,0.03);">
                                    <td style="color:var(--text-muted);text-align:center;">—</td>
                                    <td>
                                        <div style="font-weight:700;color:var(--text-primary);">${esc(c.name)}</div>
                                        <div style="font-size:10.5px;color:var(--accent);font-weight:700;">${esc(c.refCode)}</div>
                                    </td>
                                    <td>
                                        <div style="font-weight:600;color:var(--text-secondary);">No portfolio captured yet</div>
                                        <div style="font-size:10.5px;color:var(--text-muted);">Risk Profile: ${esc(c.riskProfile || "Balanced")}</div>
                                    </td>
                                    <td>
                                        <span class="ux-wrapper-badge" style="border-color:#94a3b8;color:#94a3b8;">Awaiting Account</span>
                                    </td>
                                    <td style="text-align:right;color:var(--text-muted);">R0</td>
                                    <td style="text-align:right;color:var(--text-muted);">—</td>
                                    <td><span class="ux-sw-tfsa-pill ok">FY Left: ${formatZar(c.clientTfsaFyRemainingZar ?? 46000, 0)}</span></td>
                                    <td style="text-align:right;white-space:nowrap;">
                                        <button type="button" class="pcs-qs-capture-btn cb-capture-client-btn" data-cb-capture-client="${esc(c.clientId)}" style="padding:4px 10px;font-size:11px;">⚡ + Add Portfolio</button>
                                    </td>
                                </tr>
                            `),
                            ...res.items.map(item => {
                            const isActive = item.key === activeKey;
                            const bColor = item.wrapperMeta?.badgeColor || "#38bdf8";
                            let tfsaCell = `<span style="color:var(--text-muted);font-size:11px;">—</span>`;
                            if (item.wrapper === "tfsa") {
                                if (item.clientTfsaStatus === "breach") {
                                    tfsaCell = `<span class="ux-sw-tfsa-pill breach">Breach Risk</span>`;
                                } else if (item.clientTfsaStatus === "near_cap") {
                                    tfsaCell = `<span class="ux-sw-tfsa-pill near">FY Left: ${formatZar(item.clientTfsaFyRemainingZar, 0)}</span>`;
                                } else {
                                    tfsaCell = `<span class="ux-sw-tfsa-pill ok">FY Left: ${formatZar(item.clientTfsaFyRemainingZar, 0)}</span>`;
                                }
                            }
                            const canDelete = isPortfolioDeletable(item.key);
                            const confirmingDel = _bookUiState.confirmDeleteKey === item.key;
                            return `
                                <tr class="${isActive ? "cb-row-active" : ""}">
                                    <td>
                                        <button type="button" class="ux-sw-pin-btn ${item.pinned ? "pinned" : ""}" data-cb-pin="${esc(item.key)}" title="Pin portfolio to Quick-Switch Bar">★</button>
                                    </td>
                                    <td>
                                        <div style="font-weight:700;color:var(--text-primary);">${esc(item.clientName)}</div>
                                        <div style="font-size:10.5px;color:var(--text-muted);">${esc(item.clientRef)}</div>
                                    </td>
                                    <td>
                                        <div style="font-weight:800;color:${isActive ? "#fff" : "var(--text-primary)"};">${esc(item.name)}${isActive ? ' <span class="ux-sw-active-tag">● ACTIVE</span>' : ""}</div>
                                        <div style="font-size:10.5px;color:var(--text-muted);">${item.tickerCount} ETFs${item.tickers.length ? ` · ${esc(item.tickers.slice(0, 4).join(", "))}` : ""}</div>
                                    </td>
                                    <td>
                                        <span class="ux-wrapper-badge" style="border-color:${bColor};color:${bColor};">${esc(item.wrapperMeta?.label || item.wrapper)}</span>
                                    </td>
                                    <td style="text-align:right;font-weight:700;color:var(--text-primary);">${item.aumZar > 0 ? formatZar(item.aumZar, 0) : "Model"}</td>
                                    <td style="text-align:right;font-weight:700;color:${item.driftPct >= 4 ? "#e55661" : "var(--text-secondary)"};">${item.driftPct ? `${item.driftPct.toFixed(1)}%` : "0.0%"}</td>
                                    <td>${tfsaCell}</td>
                                    <td style="text-align:right;white-space:nowrap;">
                                        <div style="display:inline-flex;align-items:center;gap:5px;justify-content:flex-end;">
                                            <button type="button" class="ux-related-pill cb-select-btn ${isActive ? "cb-select-btn--active" : ""}" data-cb-select="${esc(item.key)}">${isActive ? "✓ Active" : "Select"}</button>
                                            <button type="button" class="ux-related-pill cb-clone-btn" data-cb-clone="${esc(item.key)}" title="Clone portfolio">⧉</button>
                                            ${canDelete ? (confirmingDel
                                                ? `<button type="button" class="ux-sw-insp-danger-confirm cb-del-confirm-btn" data-cb-del-confirm="${esc(item.key)}">Delete?</button><button type="button" class="ux-related-pill cb-del-cancel-btn">✕</button>`
                                                : `<button type="button" class="ux-related-pill cb-del-btn" data-cb-del="${esc(item.key)}" title="Delete portfolio" style="color:#e55661;border-color:rgba(229,86,97,0.35);">✕</button>`) : ""}
                                        </div>
                                    </td>
                                </tr>
                            `;
                        })
                        ].join("") : `<tr><td colspan="8" style="text-align:center;padding:22px;color:var(--text-muted);">No portfolios match your current filter.</td></tr>`}
                    </tbody>
                </table>
            </div>

            <!-- Pagination Bar -->
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-top:10px;font-size:11.5px;color:var(--text-muted);">
                <span>Showing ${res.items.length} of ${res.totalCount} portfolios (Page ${res.page} of ${res.totalPages})</span>
                <div style="display:flex;align-items:center;gap:6px;">
                    <select id="cb-pagesize-select" style="padding:4px 8px;border-radius:6px;border:1px solid var(--border-color);background:var(--bg-card);color:var(--text-primary);font-size:11px;">
                        ${[10, 25, 50, 100].map(sz => `<option value="${sz}" ${_bookUiState.pageSize === sz ? "selected" : ""}>${sz} / page</option>`).join("")}
                    </select>
                    <button type="button" class="ux-related-pill" id="cb-page-prev" ${res.page <= 1 ? "disabled" : ""}>&larr; Prev</button>
                    <button type="button" class="ux-related-pill" id="cb-page-next" ${res.page >= res.totalPages ? "disabled" : ""}>Next &rarr;</button>
                </div>
            </div>
        </div>
    `;

    // Bind events
    root.querySelector("#cb-btn-open-switcher")?.addEventListener("click", () => openPortfolioSwitcherModal("all"));
    root.querySelector("#cb-btn-goto-tfsa")?.addEventListener("click", () => {
        if (window.switchTabTo) window.switchTabTo("tfsa");
    });
    root.querySelector("#cb-btn-open-capture-studio")?.addEventListener("click", () => {
        if (typeof window.openPortfolioCaptureStudio === "function") {
            window.openPortfolioCaptureStudio({ defaultWrapper: _bookUiState.wrapper === "tfsa" ? "tfsa" : "standard" });
        }
    });
    root.querySelector("#cb-btn-toggle-create")?.addEventListener("click", () => {
        _bookUiState.showCreateForm = !_bookUiState.showCreateForm;
        _bookUiState.banner = null;
        renderClientBookDirectory(containerId);
    });
    root.querySelector("#cb-search-input")?.addEventListener("input", (e) => {
        _bookUiState.search = e.target.value;
        _bookUiState.page = 1;
        renderClientBookDirectory(containerId);
    });
    root.querySelectorAll("[data-cb-chip]").forEach(btn => {
        btn.addEventListener("click", () => {
            const c = btn.dataset.cbChip;
            _bookUiState.pinnedOnly = c === "pinned";
            _bookUiState.statusFilter = c === "drift" ? "drift" : "all";
            _bookUiState.wrapper = ["tfsa", "standard", "ra_reg28", "model"].includes(c) ? c : "all";
            _bookUiState.page = 1;
            renderClientBookDirectory(containerId);
        });
    });
    root.querySelectorAll("[data-cb-pin]").forEach(btn => {
        btn.addEventListener("click", () => {
            togglePinPortfolioKey(btn.dataset.cbPin);
            renderClientBookDirectory(containerId);
        });
    });
    root.querySelectorAll(".cb-select-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            _bookUiState.confirmDeleteKey = null;
            syncUnifiedPortfolioSelection(btn.dataset.cbSelect);
            renderClientBookDirectory(containerId);
        });
    });
    root.querySelectorAll(".cb-clone-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            try {
                const res = commitPortfolioDuplicate(btn.dataset.cbClone);
                _bookUiState.confirmDeleteKey = null;
                _bookUiState.banner = { type: "success", text: `Cloned portfolio as "${res.record.name}" and activated it.` };
                renderClientBookDirectory(containerId);
            } catch (err) {
                _bookUiState.banner = { type: "error", text: err.message };
                renderClientBookDirectory(containerId);
            }
        });
    });
    root.querySelectorAll(".cb-del-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            _bookUiState.confirmDeleteKey = btn.dataset.cbDel;
            renderClientBookDirectory(containerId);
        });
    });
    root.querySelectorAll(".cb-del-cancel-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            _bookUiState.confirmDeleteKey = null;
            renderClientBookDirectory(containerId);
        });
    });
    root.querySelectorAll(".cb-del-confirm-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            try {
                const res = commitPortfolioDelete(btn.dataset.cbDelConfirm);
                _bookUiState.confirmDeleteKey = null;
                _bookUiState.banner = { type: "success", text: `Deleted portfolio "${res.name}".` };
                renderClientBookDirectory(containerId);
            } catch (err) {
                _bookUiState.banner = { type: "error", text: err.message };
                renderClientBookDirectory(containerId);
            }
        });
    });
    root.querySelectorAll(".cb-capture-client-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const cid = btn.dataset.cbCaptureClient;
            if (typeof window.openPortfolioCaptureStudio === "function") {
                window.openPortfolioCaptureStudio({ defaultClientId: cid, defaultWrapper: "standard" });
            }
        });
    });
    root.querySelector("#cb-pagesize-select")?.addEventListener("change", (e) => {
        _bookUiState.pageSize = Number(e.target.value) || 10;
        _bookUiState.page = 1;
        renderClientBookDirectory(containerId);
    });
    root.querySelector("#cb-page-prev")?.addEventListener("click", () => {
        if (_bookUiState.page > 1) { _bookUiState.page--; renderClientBookDirectory(containerId); }
    });
    root.querySelector("#cb-page-next")?.addEventListener("click", () => {
        if (_bookUiState.page < res.totalPages) { _bookUiState.page++; renderClientBookDirectory(containerId); }
    });
    root.querySelector("#cb-submit-new-client")?.addEventListener("click", () => {
        try {
            const name = root.querySelector("#cb-new-client-name")?.value || "";
            const refCode = root.querySelector("#cb-new-client-ref")?.value || "";
            const extFy = Number(root.querySelector("#cb-new-client-ext-fy")?.value || 0);
            const created = createClient({ name, refCode, externalTfsaFyZar: extFy, externalTfsaLifetimeZar: extFy });
            _bookUiState.banner = { type: "success", text: `Client "${created.name}" (${created.refCode}) created and ready for portfolios & TFSA accounts.` };
            renderClientBookDirectory(containerId);
        } catch (err) {
            _bookUiState.banner = { type: "error", text: err.message };
            renderClientBookDirectory(containerId);
        }
    });
    root.querySelector("#cb-submit-new-port")?.addEventListener("click", () => {
        try {
            const clientId = root.querySelector("#cb-new-port-client")?.value;
            const name = root.querySelector("#cb-new-port-name")?.value || "";
            const wrapper = root.querySelector("#cb-new-port-wrapper")?.value || "standard";
            const aumZar = Number(root.querySelector("#cb-new-port-aum")?.value || 0);
            const fyTfsaContributedZar = Number(root.querySelector("#cb-new-port-fy")?.value || 0);
            const rec = createClientPortfolio({ clientId, name, wrapper, aumZar, fyTfsaContributedZar });
            _bookUiState.banner = { type: "success", text: `Created ${ACCOUNT_WRAPPERS[rec.wrapper].label} portfolio "${rec.name}" and added to Client Book.` };
            _bookUiState.showCreateForm = false;
            syncUnifiedPortfolioSelection(`clientbook:${rec.portfolioId}`);
            renderClientBookDirectory(containerId);
        } catch (err) {
            _bookUiState.banner = { type: "error", text: err.message };
            renderClientBookDirectory(containerId);
        }
    });

    if (window.lucide?.createIcons) try { window.lucide.createIcons(); } catch (_) {}
}

// ─── 2. MULTI-CLIENT SARS TFSA COMPLIANCE DASHBOARD ──────────────────────────

export function renderMultiClientTfsaDashboard(containerId = "multi-client-tfsa-root") {
    if (typeof document === "undefined") return;
    const root = document.getElementById(containerId);
    if (!root) return;

    const comp = computeClientTfsaCompliance();
    if (!_tfsaUiState.simClientId && comp.clients.length > 0) {
        _tfsaUiState.simClientId = comp.clients[0].clientId;
    }

    const q = _tfsaUiState.search.trim().toLowerCase();
    const visibleClients = comp.clients.filter(c => {
        if (_tfsaUiState.statusFilter !== "all" && c.status !== _tfsaUiState.statusFilter) return false;
        if (q) {
            const hay = `${c.clientName} ${c.refCode} ${c.tfsaPortfolios.map(p => p.name).join(" ")}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    root.innerHTML = `
        <div class="cb-workspace-card glass-box" id="multi-client-tfsa-card">
            <div style="display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-bottom:14px;">
                <div>
                    <div style="font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#2ec282;">
                        Multi-Client SARS TFSA Compliance Centre &middot; ${esc(comp.fy.shortLabel)}
                    </div>
                    <h3 style="margin:3px 0 3px 0;font-size:16px;font-weight:800;color:var(--text-primary);">
                        Client-Level R46,000 Annual &amp; R500,000 Lifetime Cap Aggregation
                    </h3>
                    <p style="margin:0;font-size:12px;color:var(--text-muted);">
                        SARS enforces TFSA limits per <strong>individual taxpayer (client)</strong> across all their TFSA portfolios plus external institutions. Expand any client row to inspect or switch into individual TFSA accounts.
                    </p>
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button type="button" class="ux-related-pill" id="tfsa-cb-open-switcher">Search Client TFSAs (Alt+P)</button>
                    <button type="button" class="pcs-qs-capture-btn" id="tfsa-cb-open-capture">⚡ Smart Capture TFSA</button>
                    <button type="button" id="tfsa-cb-toggle-add" style="padding:5px 12px;border-radius:999px;border:none;background:#2ec282;color:#0b0d11;font-size:11.5px;font-weight:800;cursor:pointer;">
                        ${_tfsaUiState.showAddForm ? "Close Form" : "+ Add Client TFSA"}
                    </button>
                </div>
            </div>

            ${_tfsaUiState.banner ? `
                <div style="margin-bottom:12px;padding:9px 12px;border-radius:8px;font-size:12px;font-weight:600;background:${_tfsaUiState.banner.type === "error" ? "rgba(229, 86, 97,0.12)" : "rgba(46, 194, 130,0.12)"};border:1px solid ${_tfsaUiState.banner.type === "error" ? "rgba(229, 86, 97,0.4)" : "rgba(46, 194, 130,0.4)"};color:${_tfsaUiState.banner.type === "error" ? "#e55661" : "#2ec282"};">
                    ${esc(_tfsaUiState.banner.text)}
                </div>
            ` : ""}

            <!-- Compliance Summary KPI Strip -->
            <div class="cb-kpi-grid">
                <div class="cb-kpi-box">
                    <div class="cb-kpi-label">Clients Monitored</div>
                    <div class="cb-kpi-val">${comp.summary.totalClients} <span style="font-size:11px;font-weight:600;color:var(--text-muted);">(${comp.summary.totalTfsaAccounts} TFSAs)</span></div>
                </div>
                <div class="cb-kpi-box">
                    <div class="cb-kpi-label">Breach Risk (40% Penalty)</div>
                    <div class="cb-kpi-val" style="color:${comp.summary.breachCount > 0 ? "#e55661" : "#2ec282"};">${comp.summary.breachCount}</div>
                </div>
                <div class="cb-kpi-box">
                    <div class="cb-kpi-label">Near Cap (&lt; R5k Left)</div>
                    <div class="cb-kpi-val" style="color:#f59e0b;">${comp.summary.nearCapCount}</div>
                </div>
                <div class="cb-kpi-box">
                    <div class="cb-kpi-label">Unused FY Top-Up Headroom</div>
                    <div class="cb-kpi-val" style="color:#2ec282;">${formatZar(comp.summary.totalUnusedFyOpportunityZar, 0)}</div>
                </div>
                <div class="cb-kpi-box">
                    <div class="cb-kpi-label">Est. 40% SARS Penalty Risk</div>
                    <div class="cb-kpi-val" style="color:${comp.summary.totalPenaltyExposureZar > 0 ? "#e55661" : "var(--text-primary)"};">${formatZar(comp.summary.totalPenaltyExposureZar, 0)}</div>
                </div>
            </div>

            ${_tfsaUiState.showAddForm ? `
                <div style="margin-bottom:14px;padding:12px 14px;border-radius:10px;border:1px solid rgba(46, 194, 130,0.35);background:var(--bg-card);display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
                    <select id="tfsa-add-client" style="padding:7px 10px;border-radius:7px;border:1px solid var(--border-color);background:var(--bg-panel);color:var(--text-primary);font-size:12px;">
                        ${comp.clients.map(c => `<option value="${esc(c.clientId)}">${esc(c.clientName)} (${esc(c.refCode)})</option>`).join("")}
                    </select>
                    <input type="text" id="tfsa-add-name" placeholder="New TFSA account name (e.g. Offshore S&P 500 TFSA)" style="flex:1 1 200px;padding:7px 10px;border-radius:7px;border:1px solid var(--border-color);background:var(--bg-panel);color:var(--text-primary);font-size:12px;">
                    <input type="number" id="tfsa-add-fy" placeholder="FY Contributed (R)" min="0" style="width:145px;padding:7px 10px;border-radius:7px;border:1px solid var(--border-color);background:var(--bg-panel);color:var(--text-primary);font-size:12px;">
                    <button type="button" id="tfsa-add-submit" style="padding:7px 14px;border-radius:7px;border:none;background:#2ec282;color:#0b0d11;font-size:12px;font-weight:800;cursor:pointer;">Save Client TFSA</button>
                </div>
            ` : ""}

            <!-- Exception-First Filter Bar -->
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
                <input type="text" id="tfsa-cb-search" value="${esc(_tfsaUiState.search)}" placeholder="Search client name, #CL ref, or TFSA portfolio..." style="flex:1 1 220px;max-width:340px;padding:7px 11px;border-radius:8px;border:1px solid var(--border-color);background:var(--bg-card);color:var(--text-primary);font-size:12px;">
                <div style="display:flex;flex-wrap:wrap;gap:6px;">
                    ${[
                        { id: "all", label: `All Clients (${comp.summary.totalClients})` },
                        { id: "breach", label: `Breach Risk (${comp.summary.breachCount})` },
                        { id: "near_cap", label: `Near Cap (${comp.summary.nearCapCount})` },
                        { id: "unused_fy", label: `Unused FY Allowance (${comp.summary.unusedFyCount})` },
                        { id: "compliant", label: `Compliant (${comp.summary.compliantCount})` }
                    ].map(f => `<button type="button" class="ux-sw-chip ${_tfsaUiState.statusFilter === f.id ? "active" : ""}" data-tfsa-filter="${f.id}">${f.label}</button>`).join("")}
                </div>
            </div>

            <!-- Client-Level TFSA Compliance Grid (1 Row Per Taxpayer, Expandable Accounts) -->
            <div class="cb-table-wrap" style="margin-bottom:14px;">
                <table class="cb-table">
                    <thead>
                        <tr>
                            <th>Client (Taxpayer)</th>
                            <th>TFSA Accounts</th>
                            <th>FY Used / R46,000</th>
                            <th style="text-align:right;">FY Headroom</th>
                            <th>Lifetime / R500,000</th>
                            <th style="text-align:right;">External TFSA (FY)</th>
                            <th>SARS Status</th>
                            <th style="text-align:right;">Drill-Down</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${visibleClients.length > 0 ? visibleClients.map(c => {
                            const expanded = _tfsaUiState.expandedClientIds.has(c.clientId);
                            const barColor = c.status === "breach" ? "#e55661" : (c.status === "near_cap" ? "#f59e0b" : "#2ec282");
                            const pillCls = c.status === "breach" ? "breach" : (c.status === "near_cap" ? "near" : "ok");
                            return `
                                <tr>
                                    <td>
                                        <div style="font-weight:700;color:var(--text-primary);">${esc(c.clientName)}</div>
                                        <div style="font-size:10.5px;color:var(--text-muted);">${esc(c.refCode)} · ${esc(c.riskProfile)}</div>
                                    </td>
                                    <td><strong>${c.tfsaPortfolioCount}</strong> TFSA${c.tfsaPortfolioCount === 1 ? "" : "s"}</td>
                                    <td>
                                        <div style="font-weight:700;color:var(--text-primary);">${formatZar(c.fyTotalZar, 0)} <span style="font-size:10.5px;color:var(--text-muted);">(${c.fyPct}%)</span></div>
                                        <div class="cb-bar-track"><div class="cb-bar-fill" style="width:${Math.min(100, c.fyPct)}%;background:${barColor};"></div></div>
                                    </td>
                                    <td style="text-align:right;font-weight:800;color:${c.fyRemainingZar === 0 ? "#e55661" : "#2ec282"};">${formatZar(c.fyRemainingZar, 0)}</td>
                                    <td>
                                        <div style="font-weight:700;color:var(--text-primary);">${formatZar(c.lifetimeTotalZar, 0)} <span style="font-size:10.5px;color:var(--text-muted);">(${c.lifetimePct}%)</span></div>
                                        <div class="cb-bar-track"><div class="cb-bar-fill" style="width:${Math.min(100, c.lifetimePct)}%;background:#38bdf8;"></div></div>
                                    </td>
                                    <td style="text-align:right;">
                                        <span>${formatZar(c.fyExternalZar, 0)}</span>
                                        <button type="button" class="tfsa-edit-ext-btn" data-client-id="${esc(c.clientId)}" data-cur-fy="${c.fyExternalZar}" data-cur-life="${c.lifetimeExternalZar}" style="margin-left:4px;font-size:10px;padding:2px 6px;border-radius:4px;border:1px solid var(--border-color);background:transparent;color:var(--accent);cursor:pointer;">Edit</button>
                                    </td>
                                    <td><span class="ux-sw-tfsa-pill ${pillCls}">${esc(c.statusLabel)}</span></td>
                                    <td style="text-align:right;">
                                        <button type="button" class="ux-related-pill tfsa-expand-btn" data-expand-client="${esc(c.clientId)}">
                                            ${expanded ? "Hide Accounts ▲" : "Accounts ▼"}
                                        </button>
                                    </td>
                                </tr>
                                ${expanded ? `
                                    <tr style="background:rgba(212,168,75,0.04);">
                                        <td colspan="8" style="padding:10px 14px;">
                                            <div style="font-size:11px;font-weight:700;color:var(--accent);margin-bottom:6px;">
                                                TFSA Accounts Aggregated for ${esc(c.clientName)} (${esc(c.refCode)}):
                                            </div>
                                            ${c.tfsaPortfolios.length > 0 ? c.tfsaPortfolios.map(p => `
                                                <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:6px 10px;border-radius:7px;border:1px solid var(--border-color);background:var(--bg-card);margin-bottom:5px;font-size:11.5px;">
                                                    <span><strong>${esc(p.name)}</strong> · ${p.tickerCount} ETFs (${esc(p.tickers.join(", "))}) · AUM: ${formatZar(p.aumZar, 0)}</span>
                                                    <span style="display:flex;align-items:center;gap:10px;">
                                                        <span style="color:var(--text-secondary);">FY Used: <strong>${formatZar(p.fyTfsaContributedZar, 0)}</strong> · Lifetime: <strong>${formatZar(p.lifetimeTfsaContributedZar, 0)}</strong></span>
                                                        <button type="button" class="ux-related-pill tfsa-select-account-btn" data-select-key="${esc(p.key)}">Activate in Workspace</button>
                                                    </span>
                                                </div>
                                            `).join("") : `<div style="font-size:11.5px;color:var(--text-muted);">No platform TFSA accounts created yet for this client (tracking external TFSA declarations only).</div>`}
                                        </td>
                                    </tr>
                                ` : ""}
                            `;
                        }).join("") : `<tr><td colspan="8" style="text-align:center;padding:20px;color:var(--text-muted);">No clients match this TFSA filter.</td></tr>`}
                    </tbody>
                </table>
            </div>

            <!-- Pre-Trade Combined Client TFSA Cap Simulator -->
            <div style="padding:12px 14px;border-radius:10px;border:1px solid var(--border-color);background:var(--bg-card);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <span style="font-size:11px;font-weight:800;text-transform:uppercase;color:var(--accent);">Pre-Trade Client Cap Check:</span>
                    <select id="tfsa-sim-client" style="padding:6px 9px;border-radius:7px;border:1px solid var(--border-color);background:var(--bg-panel);color:var(--text-primary);font-size:12px;">
                        ${comp.clients.map(c => `<option value="${esc(c.clientId)}" ${_tfsaUiState.simClientId === c.clientId ? "selected" : ""}>${esc(c.clientName)} (${esc(c.refCode)})</option>`).join("")}
                    </select>
                    <input type="number" id="tfsa-sim-amount" value="${_tfsaUiState.simAmountZar}" min="100" step="500" style="width:125px;padding:6px 9px;border-radius:7px;border:1px solid var(--border-color);background:var(--bg-panel);color:var(--text-primary);font-size:12px;">
                    <button type="button" id="tfsa-sim-run-btn" style="padding:6px 12px;border-radius:7px;border:none;background:var(--accent);color:#0b0d11;font-size:12px;font-weight:800;cursor:pointer;">Validate Combined SARS Cap</button>
                </div>
                ${_tfsaUiState.simResult ? `
                    <div id="tfsa-sim-output" style="font-size:12px;font-weight:700;color:${_tfsaUiState.simResult.allowed ? "#2ec282" : "#e55661"};flex:1 1 100%;padding-top:6px;">
                        ${_tfsaUiState.simResult.allowed ? "✓ COMPLIANT: " : "⚠ BLOCKED (40% SARS PENALTY RISK): "}${esc(_tfsaUiState.simResult.reason)}
                    </div>
                ` : ""}
            </div>
        </div>
    `;

    // Bind events
    root.querySelector("#tfsa-cb-open-switcher")?.addEventListener("click", () => openPortfolioSwitcherModal("tfsa"));
    root.querySelector("#tfsa-cb-open-capture")?.addEventListener("click", () => {
        if (typeof window.openPortfolioCaptureStudio === "function") {
            window.openPortfolioCaptureStudio({ defaultWrapper: "tfsa" });
        }
    });
    root.querySelector("#tfsa-cb-toggle-add")?.addEventListener("click", () => {
        _tfsaUiState.showAddForm = !_tfsaUiState.showAddForm;
        _tfsaUiState.banner = null;
        renderMultiClientTfsaDashboard(containerId);
    });
    root.querySelector("#tfsa-cb-search")?.addEventListener("input", (e) => {
        _tfsaUiState.search = e.target.value;
        renderMultiClientTfsaDashboard(containerId);
    });
    root.querySelectorAll("[data-tfsa-filter]").forEach(btn => {
        btn.addEventListener("click", () => {
            _tfsaUiState.statusFilter = btn.dataset.tfsaFilter;
            renderMultiClientTfsaDashboard(containerId);
        });
    });
    root.querySelectorAll(".tfsa-expand-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const cid = btn.dataset.expandClient;
            if (_tfsaUiState.expandedClientIds.has(cid)) _tfsaUiState.expandedClientIds.delete(cid);
            else _tfsaUiState.expandedClientIds.add(cid);
            renderMultiClientTfsaDashboard(containerId);
        });
    });
    root.querySelectorAll(".tfsa-select-account-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            syncUnifiedPortfolioSelection(btn.dataset.selectKey);
            _tfsaUiState.banner = { type: "success", text: "Client TFSA portfolio locked into global workspace context." };
            renderMultiClientTfsaDashboard(containerId);
        });
    });
    root.querySelectorAll(".tfsa-edit-ext-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const cid = btn.dataset.clientId;
            const curFy = Number(btn.dataset.curFy || 0);
            const curLife = Number(btn.dataset.curLife || 0);
            const nextFyStr = window.prompt("External FY TFSA contributions declared at other SA banks/brokers (ZAR):", String(curFy));
            if (nextFyStr === null) return;
            const nextLifeStr = window.prompt("External Lifetime TFSA contributions declared at other institutions (ZAR):", String(curLife));
            if (nextLifeStr === null) return;
            updateClientExternalTfsa(cid, {
                externalTfsaFyZar: Number(nextFyStr) || 0,
                externalTfsaLifetimeZar: Number(nextLifeStr) || 0
            });
            _tfsaUiState.banner = { type: "success", text: "Updated client's external SARS TFSA declaration and recalculated combined cap." };
            renderMultiClientTfsaDashboard(containerId);
        });
    });
    root.querySelector("#tfsa-add-submit")?.addEventListener("click", () => {
        try {
            const clientId = root.querySelector("#tfsa-add-client")?.value;
            const name = root.querySelector("#tfsa-add-name")?.value || "";
            const fyVal = Number(root.querySelector("#tfsa-add-fy")?.value || 0);
            const rec = createClientPortfolio({ clientId, name, wrapper: "tfsa", aumZar: fyVal, fyTfsaContributedZar: fyVal, lifetimeTfsaContributedZar: fyVal });
            _tfsaUiState.showAddForm = false;
            _tfsaUiState.expandedClientIds.add(clientId);
            _tfsaUiState.banner = { type: "success", text: `Added TFSA account "${rec.name}" and rolled it into the client's combined SARS cap.` };
            renderMultiClientTfsaDashboard(containerId);
        } catch (err) {
            _tfsaUiState.banner = { type: "error", text: err.message };
            renderMultiClientTfsaDashboard(containerId);
        }
    });
    root.querySelector("#tfsa-sim-run-btn")?.addEventListener("click", () => {
        const cid = root.querySelector("#tfsa-sim-client")?.value;
        const amt = Number(root.querySelector("#tfsa-sim-amount")?.value || 0);
        _tfsaUiState.simClientId = cid;
        _tfsaUiState.simAmountZar = amt;
        _tfsaUiState.simResult = validateClientTfsaContribution(cid, amt, comp);
        renderMultiClientTfsaDashboard(containerId);
    });
}

if (typeof window !== "undefined") {
    window.renderClientBookDirectory = renderClientBookDirectory;
    window.renderMultiClientTfsaDashboard = renderMultiClientTfsaDashboard;
}
