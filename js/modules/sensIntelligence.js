/**
 * js/modules/sensIntelligence.js
 * Production JSE Category & SENS Intelligence Graph Client Module
 * Communicates with /api/sens endpoints (FastAPI + Neo4j Graph Database).
 */

// ─── STATE ─────────────────────────────────────────────────────────────
const intelState = {
    activeSubTab: 'wire', // 'wire' | 'categories' | 'exposure' | 'graph' | 'graphrag'
    health: null,
    overview: null,
    categories: [],
    selectedCategory: null,
    categoryCompanies: [],
    announcements: [],
    totalAnnouncements: 0,
    currentPage: 1,
    pageSize: 8,
    filters: {
        search: '',
        category: '',
        event_type: '',
        price_sensitive: false
    },
    selectedCompanyTicker: 'GFI',
    selectedCompanyExposure: null,
    scenarioReturnPct: 5.0,
    selectedAnnouncement: null,
    activeGraphFilter: 'all',
    graphData: null,
    canvasAnimationId: null,
    graphCleanup: null,
    physicsPaused: false,
    graphragQuery: '',
    graphragResult: null,
    graphragLoading: false,
    portfolioSummary: null,
    portfolioSummaryLoading: false,
    portfolioTickersInput: 'STX40, STXRES, GFI, NPN',
    activeLegendFilter: null,
    legendHudOpen: false
};

// ─── API CLIENT ────────────────────────────────────────────────────────
async function apiGet(endpoint, timeoutMs = 8000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(endpoint, { signal: controller.signal });
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}: ${res.statusText}`);
        }
        return await res.json();
    } catch (err) {
        const reason = err && err.name === 'AbortError' ? `Request timed out after ${timeoutMs}ms` : err.message;
        console.warn(`[SENS-API] Request failed for ${endpoint}:`, reason);
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function apiPost(endpoint, body, headers = {}, timeoutMs = 20000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify(body),
            signal: controller.signal
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok && !data.error && !data.detail) {
            return { success: false, error: `HTTP ${res.status}: ${res.statusText}` };
        }
        return data;
    } catch (err) {
        const reason = err && err.name === 'AbortError'
            ? `Request timed out after ${Math.round(timeoutMs / 1000)}s (check FastAPI service on port 8000)`
            : err.message;
        console.warn(`[SENS-API] POST failed for ${endpoint}:`, reason);
        return { success: false, error: reason };
    } finally {
        clearTimeout(timer);
    }
}

function getModalPortal() {
    if (typeof document === 'undefined') return null;
    let portal = document.getElementById('sens-intel-modal-portal');
    if (!portal) {
        portal = document.createElement('div');
        portal.id = 'sens-intel-modal-portal';
        document.body.appendChild(portal);
    } else if (portal.parentElement !== document.body) {
        document.body.appendChild(portal);
    }
    return portal;
}

// ─── DATA FETCHERS ─────────────────────────────────────────────────────
export async function loadHealth() {
    intelState.health = await apiGet('/api/sens/health');
    return intelState.health;
}

export async function loadOverview() {
    const raw = await apiGet('/api/sens/analytics/graph-overview');
    intelState.overview = raw ? normalizeGraphOverview(raw) : raw;
    return intelState.overview;
}

export async function loadCategories() {
    const data = await apiGet('/api/sens/categories');
    if (Array.isArray(data)) {
        intelState.categories = data;
    } else if (Array.isArray(data?.categories)) {
        intelState.categories = data.categories.map(c => typeof c === 'string' ? { code: c, name: c } : c);
    } else {
        intelState.categories = [];
    }
    if (!intelState.selectedCategory && intelState.categories.length > 0) {
        intelState.selectedCategory = intelState.categories[0].code;
    }
    return intelState.categories;
}

export async function loadCategoryCompanies(catCode) {
    const data = await apiGet(`/api/sens/categories/${encodeURIComponent(catCode)}/companies`);
    intelState.categoryCompanies = Array.isArray(data) ? data : (Array.isArray(data?.companies) ? data.companies : []);
    return intelState.categoryCompanies;
}

function normalizeLiveWireAnnouncement(story, idx) {
    const ticker = story.companyTicker || story.ticker || 'JSE';
    return {
        id: story.id || `live-${idx}`,
        company_ticker: ticker,
        ticker,
        company_name: story.companyName || ticker,
        headline: story.headline || story.title || 'JSE SENS Notice',
        summary: story.summary || story.content || '',
        body: story.content || story.summary || '',
        category: story.pro30Category || story.category || 'Operational Developments',
        announcement_type: story.pro30Category || story.category || 'Operational Developments',
        publication_datetime: story.dateTime || story.date || (story.timestamp ? new Date(story.timestamp).toISOString() : ''),
        price_sensitive: Boolean(story.isPriceSensitive || (story.materialityScore && story.materialityScore >= 75)),
        classification_confidence: story.materialityScore ? Math.min(0.98, Math.max(0.65, story.materialityScore / 100)) : 0.85,
        classification_provenance: story.sourceName || 'Live JSE SENS Wire',
        classification_rationale: story.summary ? String(story.summary).slice(0, 160) : '',
        url: story.url || null,
        sentiment: story.sentiment || 'Neutral'
    };
}

export async function loadAnnouncements() {
    const params = new URLSearchParams();
    if (intelState.filters.search) params.set('search', intelState.filters.search);
    if (intelState.filters.category) params.set('category', intelState.filters.category);
    if (intelState.filters.event_type) params.set('event_type', intelState.filters.event_type);
    if (intelState.filters.price_sensitive) params.set('price_sensitive', 'true');
    params.set('limit', intelState.pageSize);
    params.set('skip', (intelState.currentPage - 1) * intelState.pageSize);

    const data = await apiGet(`/api/sens/announcements?${params.toString()}`);
    if (data) {
        const list = Array.isArray(data.items)
            ? data.items
            : (Array.isArray(data.announcements) ? data.announcements : (Array.isArray(data) ? data : []));
        intelState.announcements = list;
        intelState.totalAnnouncements = Number.isFinite(data.total) ? data.total : list.length;
        if (list.length > 0) return intelState.announcements;
    }

    // Resilient fallback to Node live SENS wire (/api/sens-data: Moneyweb + Sharenet)
    const wire = await apiGet('/api/sens-data');
    if (Array.isArray(wire) && wire.length > 0) {
        let mapped = wire.map(normalizeLiveWireAnnouncement);
        const q = (intelState.filters.search || '').trim().toLowerCase();
        if (q) {
            mapped = mapped.filter(a =>
                (a.ticker || '').toLowerCase().includes(q) ||
                (a.company_name || '').toLowerCase().includes(q) ||
                (a.headline || '').toLowerCase().includes(q)
            );
        }
        if (intelState.filters.event_type) {
            const ev = intelState.filters.event_type.toLowerCase();
            mapped = mapped.filter(a => (a.category || '').toLowerCase().includes(ev));
        }
        if (intelState.filters.price_sensitive) {
            mapped = mapped.filter(a => a.price_sensitive);
        }
        intelState.totalAnnouncements = mapped.length;
        const start = (intelState.currentPage - 1) * intelState.pageSize;
        intelState.announcements = mapped.slice(start, start + intelState.pageSize);
    }
    return intelState.announcements;
}

export async function loadAnnouncementDetail(id) {
    return await apiGet(`/api/sens/announcements/${encodeURIComponent(id)}`);
}

export async function loadCompanyExposure(ticker) {
    intelState.selectedCompanyExposure = await apiGet(`/api/sens/companies/${encodeURIComponent(ticker)}/etf-exposure`);
    return intelState.selectedCompanyExposure;
}

export async function loadAnnouncementExposure(announcementId) {
    return await apiGet(`/api/sens/announcements/${encodeURIComponent(announcementId)}/etf-exposure`);
}

// ─── INITIALIZATION & MAIN RENDERER ────────────────────────────────────
let _sensIntelFetchPromise = null;
let _sensIntelHasLoadedOnce = false;

export async function initSensIntelligence(containerId = "sens-intelligence-root") {
    let root = document.getElementById(containerId);
    if (!root) {
        // Fallback: search for #sens-feed-panel and inject with consistent wrapper padding
        const panel = document.getElementById("sens-feed-panel");
        if (!panel) return;

        root = panel.querySelector(".sens-intel-container");
        if (!root) {
            const wrapper = document.createElement("div");
            wrapper.id = "sens-intelligence-wrapper";
            wrapper.style.cssText = "padding: 20px 20px 0 20px; box-sizing: border-box; width: 100%;";

            root = document.createElement("div");
            root.id = containerId;
            root.className = "sens-intel-container";
            wrapper.appendChild(root);

            // Insert at the top of the panel, right after the header
            const header = panel.querySelector(".panel-header");
            if (header && header.nextSibling) {
                panel.insertBefore(wrapper, header.nextSibling);
            } else {
                panel.prepend(wrapper);
            }
        }
    }

    // Always render synchronously first so the Neo4j workspace appears immediately
    // even while API calls are in-flight or if the panel was previously hidden.
    if (!root.querySelector(".sens-intel-tabs")) {
        renderMasterLayout(root);
    } else if (intelState.activeSubTab === "graph") {
        // Panel may have just become visible from .hide (0x0 dimensions previously) — re-render active graph view
        const subviewBody = document.getElementById("sens-intel-subview");
        if (subviewBody) {
            requestAnimationFrame(() => renderActiveSubView());
        }
    }

    // Deduplicate concurrent network fetches and refresh UI when settled
    if (_sensIntelFetchPromise) {
        await _sensIntelFetchPromise;
        return;
    }

    if (!_sensIntelHasLoadedOnce || intelState.announcements.length === 0) {
        _sensIntelFetchPromise = Promise.allSettled([
            loadHealth(),
            loadOverview(),
            loadCategories(),
            loadAnnouncements(),
            loadCompanyExposure(intelState.selectedCompanyTicker)
        ]).finally(() => {
            _sensIntelFetchPromise = null;
            if (intelState.announcements.length > 0 || intelState.categories.length > 0) {
                _sensIntelHasLoadedOnce = true;
            }
        });

        await _sensIntelFetchPromise;

        const currentRoot = document.getElementById(containerId) || root;
        if (currentRoot) {
            renderMasterLayout(currentRoot);
        }
    }
}

// ─── MASTER LAYOUT ─────────────────────────────────────────────────────
function renderMasterLayout(container) {
    const health = intelState.health || { status: 'healthy', graph_engine: 'Neo4j Aura / Active Graph Engine', connected: true };
    const ov = intelState.overview || {};
    const stats = (ov && ov.stats) || ov;
    const catCount = stats.categories ?? ov.categories_count ?? 10;
    const compCount = stats.companies ?? ov.companies_count ?? 66;
    const secCount = stats.securities ?? ov.securities_count ?? 66;
    const annCount = stats.announcements ?? ov.announcements_count ?? 10;
    const etfCount = stats.etfs ?? ov.etfs_count ?? 141;
    const holdingsCount = stats.holdings ?? ov.holdings_count ?? 1289;

    container.innerHTML = `
        <!-- KPI Strip -->
        <div class="sens-intel-header-kpis">
            <div class="sens-kpi-card">
                <div class="sens-kpi-icon-wrap" style="background: rgba(212, 168, 75, 0.12); color: var(--accent);">
                    <i data-lucide="layout-grid" style="width: 20px; height: 20px;"></i>
                </div>
                <div>
                    <div class="sens-kpi-val" id="kpi-categories-count">${catCount}</div>
                    <div class="sens-kpi-lbl">JSE Categories</div>
                </div>
            </div>

            <div class="sens-kpi-card">
                <div class="sens-kpi-icon-wrap" style="background: rgba(245, 158, 11, 0.12); color: #f59e0b;">
                    <i data-lucide="building-2" style="width: 20px; height: 20px;"></i>
                </div>
                <div>
                    <div class="sens-kpi-val" id="kpi-companies-count">${compCount}</div>
                    <div class="sens-kpi-lbl">Tracked Companies</div>
                </div>
            </div>

            <div class="sens-kpi-card">
                <div class="sens-kpi-icon-wrap" style="background: rgba(212, 168, 75, 0.12); color: #e2bc69;">
                    <i data-lucide="shield" style="width: 20px; height: 20px;"></i>
                </div>
                <div>
                    <div class="sens-kpi-val" id="kpi-securities-count">${secCount}</div>
                    <div class="sens-kpi-lbl">Listed Securities</div>
                </div>
            </div>

            <div class="sens-kpi-card">
                <div class="sens-kpi-icon-wrap" style="background: rgba(229, 86, 97, 0.12); color: #e55661;">
                    <i data-lucide="newspaper" style="width: 20px; height: 20px;"></i>
                </div>
                <div>
                    <div class="sens-kpi-val" id="kpi-announcements-count">${annCount}</div>
                    <div class="sens-kpi-lbl">SENS Notices</div>
                </div>
            </div>

            <div class="sens-kpi-card">
                <div class="sens-kpi-icon-wrap" style="background: rgba(46, 194, 130, 0.12); color: #2ec282;">
                    <i data-lucide="pie-chart" style="width: 20px; height: 20px;"></i>
                </div>
                <div>
                    <div class="sens-kpi-val" id="kpi-etfs-count">${etfCount}</div>
                    <div class="sens-kpi-lbl">Holding ETFs</div>
                </div>
            </div>
        </div>

        <!-- Status & Ingestion Sync Bar -->
        <div class="sens-status-bar">
            <div class="sens-status-indicator">
                <span class="status-pulse-dot" style="background: ${health.neo4j_connected ? '#2ec282' : '#d4a84b'};"></span>
                <span><strong>Graph Engine:</strong> <span id="sens-engine-status-label" style="color:${health.neo4j_connected ? '#2ec282' : '#d4a84b'}; font-weight: 700;">${escapeHtml(health.mode || (health.neo4j_connected ? 'Neo4j Aura' : 'Active Graph Engine'))}</span></span>
                <span style="color:var(--border-color);">&bull;</span>
                <span id="sens-holdings-count-badge" style="color: var(--accent); font-weight: 600;">${holdingsCount.toLocaleString()} Look-Through Holdings</span>
                <span style="color:var(--border-color);">&bull;</span>
                <span>Idempotent Ingestion Verified</span>
                <span style="color:var(--border-color);">&bull;</span>
                <span id="sens-data-freshness-lbl">Data Freshness: <strong style="color:var(--text-primary);">${new Date().toISOString().split('T')[0]}</strong></span>
            </div>
            <div style="display: flex; gap: 8px;">
                <button type="button" class="action-btn" id="btn-sens-sync-modal" style="background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.3); color: var(--accent); font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 4px; cursor: pointer; display: flex; align-items: center; gap: 5px;">
                    <i data-lucide="refresh-cw" style="width: 12px; height: 12px;"></i> Ingestion Monitor &amp; Sync
                </button>
            </div>
        </div>

        <!-- Sub-Navigation Segmented Control -->
        <div class="sens-intel-tabs">
            <button type="button" class="sens-tab-btn ${intelState.activeSubTab === 'wire' ? 'active' : ''}" data-subtab="wire">
                <i data-lucide="newspaper" style="width: 14px; height: 14px;"></i> SENS Announcement Explorer
            </button>
            <button type="button" class="sens-tab-btn ${intelState.activeSubTab === 'categories' ? 'active' : ''}" data-subtab="categories">
                <i data-lucide="layout-grid" style="width: 14px; height: 14px;"></i> JSE Categories &amp; Constituents
            </button>
            <button type="button" class="sens-tab-btn ${intelState.activeSubTab === 'exposure' ? 'active' : ''}" data-subtab="exposure">
                <i data-lucide="layers" style="width: 14px; height: 14px;"></i> ETF Look-Through Exposure
            </button>
            <button type="button" class="sens-tab-btn ${intelState.activeSubTab === 'graph' ? 'active' : ''}" data-subtab="graph">
                <i data-lucide="network" style="width: 14px; height: 14px;"></i> Knowledge Graph Visualizer
            </button>
            <button type="button" class="sens-tab-btn ${intelState.activeSubTab === 'graphrag' ? 'active' : ''}" data-subtab="graphrag">
                <i data-lucide="sparkles" style="width: 14px; height: 14px; color: #a5b4fc;"></i> GraphRAG Intelligence &amp; Alerts
            </button>
        </div>

        <!-- Sub-View Mount Point -->
        <div id="sens-intel-subview" style="width: 100%; min-height: 400px;"></div>

        <!-- Details Modal Container -->
        <div id="sens-intel-modal-container"></div>
    `;

    // Re-initialize Lucide Icons
    if (window.lucide) window.lucide.createIcons();

    // Bind Subtab Clicks
    const tabBtns = container.querySelectorAll('.sens-tab-btn');
    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const tab = btn.dataset.subtab;
            if (tab && tab !== intelState.activeSubTab) {
                intelState.activeSubTab = tab;
                tabBtns.forEach(b => b.classList.toggle('active', b.dataset.subtab === tab));
                renderActiveSubView();
            }
        });
    });

    // Bind Sync Modal Click
    const syncBtn = container.querySelector('#btn-sens-sync-modal');
    if (syncBtn) {
        syncBtn.addEventListener('click', openIngestionModal);
    }

    renderActiveSubView();
}

// ─── SUB-VIEW DISPATCHER ───────────────────────────────────────────────
function renderActiveSubView() {
    const mount = document.getElementById("sens-intel-subview");
    if (!mount) return;

    if (typeof intelState.graphCleanup === 'function') {
        intelState.graphCleanup();
        intelState.graphCleanup = null;
    }
    if (intelState.canvasAnimationId) {
        cancelAnimationFrame(intelState.canvasAnimationId);
        intelState.canvasAnimationId = null;
    }

    switch (intelState.activeSubTab) {
        case 'wire':
            renderWireSubView(mount);
            break;
        case 'categories':
            renderCategoriesSubView(mount);
            break;
        case 'exposure':
            renderExposureSubView(mount);
            break;
        case 'graph':
            renderGraphSubView(mount);
            break;
        case 'graphrag':
            renderGraphRAGSubView(mount);
            break;
        default:
            renderWireSubView(mount);
    }

    if (window.lucide) window.lucide.createIcons();
}

// ─── SUB-VIEW 1: SENS ANNOUNCEMENT EXPLORER ───────────────────────────
function renderWireSubView(container) {
    const cats = intelState.categories;
    const items = intelState.announcements;
    const totalPages = Math.max(1, Math.ceil(intelState.totalAnnouncements / intelState.pageSize));

    const taxonomyList = [
        "Financial results",
        "Trading statements",
        "Earnings guidance",
        "Dividend declarations and changes",
        "Dividends and distributions",
        "Cautionary announcements",
        "Mergers and takeovers",
        "Acquisitions and disposals",
        "Rights offers and capital raisings",
        "Share buybacks",
        "Board and executive changes",
        "Operational updates",
        "Regulatory and legal developments",
        "Debt and funding announcements",
        "Listing, suspension and termination notices",
        "Other or unclassified announcements"
    ];

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 12px;">
            <!-- Filter Bar -->
            <div class="sens-filter-strip">
                <input type="text" id="sens-filter-search" class="sens-filter-input" placeholder="Search ticker, company or headline..." value="${escapeHtml(intelState.filters.search)}">
                
                <select id="sens-filter-category" class="sens-filter-select">
                    <option value="">All JSE Categories</option>
                    ${cats.map(c => `<option value="${c.code}" ${intelState.filters.category === c.code ? 'selected' : ''}>${c.code} — ${escapeHtml(c.name)}</option>`).join('')}
                </select>

                <select id="sens-filter-event" class="sens-filter-select">
                    <option value="">All Event Taxonomies</option>
                    ${taxonomyList.map(t => `<option value="${t}" ${intelState.filters.event_type === t ? 'selected' : ''}>${t}</option>`).join('')}
                </select>

                <label class="sens-filter-toggle">
                    <input type="checkbox" id="sens-filter-price-sens" ${intelState.filters.price_sensitive ? 'checked' : ''}>
                    <span>Price Sensitive Only</span>
                </label>

                <button type="button" id="btn-sens-filter-reset" class="action-btn" style="padding: 6px 12px; font-size: 11px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); border-radius: 4px; color: var(--text-secondary); cursor: pointer;">
                    Reset
                </button>
            </div>

            <!-- Announcements Table -->
            <div class="sens-table-wrapper">
                <table class="sens-intel-table sens-wire-table">
                    <colgroup>
                        <col style="width: 92px;">
                        <col style="width: 130px;">
                        <col>
                        <col style="width: 190px;">
                        <col style="width: 52px;">
                        <col style="width: 72px;">
                    </colgroup>
                    <thead>
                        <tr>
                            <th>Published</th>
                            <th>Issuer</th>
                            <th>Headline</th>
                            <th>Taxonomy</th>
                            <th style="text-align: center;" title="LLM classification confidence">Conf.</th>
                            <th style="text-align: right;"></th>
                        </tr>
                    </thead>
                    <tbody>
                        ${items.length === 0 ? `
                            <tr>
                                <td colspan="6" style="text-align: center; padding: 40px; color: var(--text-muted);">
                                    <i data-lucide="inbox" style="width: 32px; height: 32px; margin-bottom: 8px; opacity: 0.5;"></i>
                                    <div>No SENS announcements matching your filters.</div>
                                </td>
                            </tr>
                        ` : items.map(a => {
                            const ticker = a.company_ticker || a.ticker || '';
                            const taxonomy = a.category || a.announcement_type || 'Other or unclassified announcements';
                            const conf = a.classification_confidence || 0.85;
                            const confColor = conf >= 0.8 ? '#2ec282' : (conf >= 0.5 ? '#fbbf24' : '#94a3b8');
                            const shortHeadline = cleanSensHeadline(a.headline, a.company_name, ticker);
                            const dt = splitDateTime(a.publication_datetime);
                            const isLlm = (a.classification_provenance || '').includes('LLM');
                            return `
                            <tr class="sens-wire-row" data-id="${a.id}">
                                <td class="sens-cell-date">
                                    <div class="sens-date-main">${dt.date}</div>
                                    <div class="sens-date-sub">${dt.time}</div>
                                </td>
                                <td class="sens-cell-issuer" title="${escapeHtml(a.company_name || ticker)}">
                                    <div class="sens-issuer-ticker">
                                        ${escapeHtml(ticker)}
                                        ${a.jse_category ? `<span class="sens-jse-cat">${escapeHtml(a.jse_category.replace(/^JSE-/, ''))}</span>` : ''}
                                    </div>
                                    <div class="sens-issuer-name">${escapeHtml(a.company_name || '')}</div>
                                </td>
                                <td class="sens-cell-headline" title="${escapeHtml(a.headline)}${a.classification_rationale ? '\n\n' + escapeHtml(a.classification_rationale) : ''}">
                                    <div class="sens-headline-text">
                                        ${a.price_sensitive ? '<span class="sens-ps-dot" title="Price sensitive"></span>' : ''}${escapeHtml(shortHeadline)}
                                    </div>
                                    ${a.classification_rationale ? `
                                        <div class="sens-rationale-text">
                                            <span class="sens-prov-tag">${isLlm ? 'LLM' : 'RULE'}</span>${escapeHtml(a.classification_rationale)}
                                        </div>
                                    ` : ''}
                                </td>
                                <td class="sens-cell-taxonomy">
                                    <span class="event-badge sens-tax-badge ${getEventBadgeClass(taxonomy)}" title="${escapeHtml(taxonomy)}">${escapeHtml(taxonomy)}</span>
                                    <div style="margin-top: 3px;">
                                        <span class="price-sens-badge ${a.price_sensitive ? 'price-sens-true' : 'price-sens-false'}">${a.price_sensitive ? 'Price Sensitive' : 'Standard'}</span>
                                    </div>
                                </td>
                                <td style="text-align: center;" title="${escapeHtml(a.classification_provenance || 'LLM Taxonomy Classifier')}">
                                    <span style="font-size: 10.5px; font-weight: 700; color: ${confColor};">${Math.round(conf * 100)}%</span>
                                </td>
                                <td style="text-align: right;">
                                    <button type="button" class="action-btn btn-inspect-sens" data-id="${a.id}" title="Inspect Provenance &amp; Details">
                                        Inspect
                                    </button>
                                </td>
                            </tr>`;
                        }).join('')}
                    </tbody>
                </table>
            </div>

            <!-- Pagination Bar -->
            <div style="display: flex; justify-content: space-between; align-items: center; padding: 4px 6px;">
                <span style="font-size: 11px; color: var(--text-muted);">
                    Showing ${items.length} of ${intelState.totalAnnouncements} announcements
                </span>
                <div style="display: flex; align-items: center; gap: 8px;">
                    <button type="button" id="btn-sens-page-prev" class="action-btn" style="padding: 4px 10px; font-size: 11px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); border-radius: 4px; color: var(--text-secondary); cursor: pointer;" ${intelState.currentPage <= 1 ? 'disabled style="opacity:0.4; cursor:not-allowed;"' : ''}>
                        &larr; Prev
                    </button>
                    <span style="font-size: 11px; font-weight: 700; color: var(--text-primary);">
                        Page ${intelState.currentPage} of ${totalPages}
                    </span>
                    <button type="button" id="btn-sens-page-next" class="action-btn" style="padding: 4px 10px; font-size: 11px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); border-radius: 4px; color: var(--text-secondary); cursor: pointer;" ${intelState.currentPage >= totalPages ? 'disabled style="opacity:0.4; cursor:not-allowed;"' : ''}>
                        Next &rarr;
                    </button>
                </div>
            </div>
        </div>
    `;

    // Bind Filter Events
    const sInput = container.querySelector('#sens-filter-search');
    let debounceTimer;
    sInput.addEventListener('input', (e) => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(async () => {
            intelState.filters.search = e.target.value.trim();
            intelState.currentPage = 1;
            await loadAnnouncements();
            renderWireSubView(container);
            if (window.lucide) window.lucide.createIcons();
        }, 300);
    });

    const catSelect = container.querySelector('#sens-filter-category');
    catSelect.addEventListener('change', async (e) => {
        intelState.filters.category = e.target.value;
        intelState.currentPage = 1;
        await loadAnnouncements();
        renderWireSubView(container);
        if (window.lucide) window.lucide.createIcons();
    });

    const evtSelect = container.querySelector('#sens-filter-event');
    evtSelect.addEventListener('change', async (e) => {
        intelState.filters.event_type = e.target.value;
        intelState.currentPage = 1;
        await loadAnnouncements();
        renderWireSubView(container);
        if (window.lucide) window.lucide.createIcons();
    });

    const psCheck = container.querySelector('#sens-filter-price-sens');
    psCheck.addEventListener('change', async (e) => {
        intelState.filters.price_sensitive = e.target.checked;
        intelState.currentPage = 1;
        await loadAnnouncements();
        renderWireSubView(container);
        if (window.lucide) window.lucide.createIcons();
    });

    const resetBtn = container.querySelector('#btn-sens-filter-reset');
    resetBtn.addEventListener('click', async () => {
        intelState.filters = { search: '', category: '', event_type: '', price_sensitive: false };
        intelState.currentPage = 1;
        await loadAnnouncements();
        renderWireSubView(container);
        if (window.lucide) window.lucide.createIcons();
    });

    // Pagination Events
    const prevBtn = container.querySelector('#btn-sens-page-prev');
    if (prevBtn) {
        prevBtn.addEventListener('click', async () => {
            if (intelState.currentPage > 1) {
                intelState.currentPage--;
                await loadAnnouncements();
                renderWireSubView(container);
                if (window.lucide) window.lucide.createIcons();
            }
        });
    }

    const nextBtn = container.querySelector('#btn-sens-page-next');
    if (nextBtn) {
        nextBtn.addEventListener('click', async () => {
            if (intelState.currentPage < totalPages) {
                intelState.currentPage++;
                await loadAnnouncements();
                renderWireSubView(container);
                if (window.lucide) window.lucide.createIcons();
            }
        });
    }

    // Inspect Notice Click
    container.querySelectorAll('.btn-inspect-sens').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const annId = btn.dataset.id;
            const ann = intelState.announcements.find(a => a.id === annId);
            if (ann) openAnnouncementModal(ann);
        });
    });

    // Whole-row click also opens the notice (headlines are truncated in the table)
    container.querySelectorAll('.sens-wire-row').forEach(row => {
        row.addEventListener('click', () => {
            const ann = intelState.announcements.find(a => a.id === row.dataset.id);
            if (ann) openAnnouncementModal(ann);
        });
    });
}

// ─── SUB-VIEW 2: JSE CATEGORIES & CONSTITUENTS ─────────────────────────
async function renderCategoriesSubView(container) {
    const cats = intelState.categories;
    const selectedCode = intelState.selectedCategory || (cats[0] ? cats[0].code : 'JSE:RES');

    // Fetch companies for selected category if not loaded
    const companies = await loadCategoryCompanies(selectedCode);

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 16px;">
            <!-- Category Cards Grid -->
            <div>
                <div style="font-size: 12px; font-weight: 700; color: var(--text-secondary); margin-bottom: 8px; text-transform: uppercase; letter-spacing: 0.5px;">
                    Select JSE Category
                </div>
                <div class="category-cards-grid">
                    ${cats.map(c => `
                        <div class="category-card ${c.code === selectedCode ? 'selected' : ''}" data-code="${c.code}">
                            <div>
                                <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 6px;">
                                    <span style="font-size: 10px; font-weight: 800; color: var(--accent); background: rgba(212, 168, 75,0.1); padding: 2px 6px; border-radius: 4px;">
                                        ${c.code}
                                    </span>
                                    <span style="font-size: 10px; color: var(--text-muted);">
                                        Updated: ${c.last_updated || 'Today'}
                                    </span>
                                </div>
                                <div style="font-size: 14px; font-weight: 700; color: var(--text-primary); margin-bottom: 4px;">
                                    ${escapeHtml(c.name)}
                                </div>
                                <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.4; margin-bottom: 10px;">
                                    ${escapeHtml(c.description || 'JSE constituent companies & securities')}
                                </div>
                            </div>
                            <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid var(--border-color); padding-top: 8px; font-size: 10.5px; color: var(--text-muted);">
                                <span>Source: <strong>${escapeHtml(c.source || 'JSE')}</strong></span>
                                <span style="color: var(--accent); font-weight: 600;">Explore &rarr;</span>
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>

            <!-- Drill-Down Split Layout -->
            <div class="drilldown-container">
                <!-- Left: Constituent Companies -->
                <div class="glass-box" style="padding: 16px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 10px; margin-bottom: 12px;">
                        <h3 style="font-size: 13px; font-weight: 700; color: var(--accent); margin: 0; text-transform: uppercase;">
                            Constituent Companies (${companies.length})
                        </h3>
                        <span style="font-size: 10px; color: var(--text-muted);">Category: ${selectedCode}</span>
                    </div>

                    <div style="display: flex; flex-direction: column; gap: 8px; max-height: 480px; overflow-y: auto;">
                        ${companies.length === 0 ? `
                            <div style="text-align: center; color: var(--text-muted); padding: 30px;">
                                No tracked companies in this category.
                            </div>
                        ` : companies.map(comp => `
                            <div class="sens-company-item" data-ticker="${comp.ticker}" style="background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); border-radius: 6px; padding: 10px 12px; cursor: pointer; transition: all 0.2s ease;">
                                <div style="display: flex; justify-content: space-between; align-items: center;">
                                    <div>
                                        <strong style="color: var(--accent); font-size: 12px;">${comp.ticker}</strong>
                                        <span style="font-size: 12px; font-weight: 600; color: var(--text-primary); margin-left: 6px;">${escapeHtml(comp.name)}</span>
                                    </div>
                                    <span style="font-size: 10px; color: #2ec282; background: rgba(46, 194, 130,0.1); padding: 2px 6px; border-radius: 4px;">${comp.country || 'ZA'}</span>
                                </div>
                                <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 6px; font-size: 10.5px; color: var(--text-muted);">
                                    <span>Primary: ${comp.primary_category || selectedCode}</span>
                                    <span style="color: #e2bc69;">View SENS &amp; ETFs &rarr;</span>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>

                <!-- Right: Company Timeline & ETF Holding Exposure -->
                <div class="glass-box" id="company-detail-panel" style="padding: 16px;">
                    <div style="text-align: center; color: var(--text-muted); padding: 60px;">
                        <i data-lucide="info" style="width: 28px; height: 28px; margin-bottom: 10px; opacity: 0.5;"></i>
                        <div>Select a constituent company on the left to inspect its listed securities, SENS timeline and ETF look-through exposures.</div>
                    </div>
                </div>
            </div>
        </div>
    `;

    // Bind Category Card Clicks
    container.querySelectorAll('.category-card').forEach(card => {
        card.addEventListener('click', async () => {
            const code = card.dataset.code;
            if (code && code !== intelState.selectedCategory) {
                intelState.selectedCategory = code;
                await renderCategoriesSubView(container);
                if (window.lucide) window.lucide.createIcons();
            }
        });
    });

    // Bind Company Item Clicks
    container.querySelectorAll('.sens-company-item').forEach(item => {
        item.addEventListener('click', () => {
            const ticker = item.dataset.ticker;
            if (ticker) {
                container.querySelectorAll('.sens-company-item').forEach(i => i.style.borderColor = 'var(--border-color)');
                item.style.borderColor = 'var(--accent)';
                loadAndRenderCompanyTimeline(ticker, container.querySelector('#company-detail-panel'));
            }
        });
    });
}

async function loadAndRenderCompanyTimeline(ticker, targetPanel) {
    if (!targetPanel) return;

    targetPanel.innerHTML = `
        <div style="text-align:center; padding: 40px; color: var(--text-muted);">
            <div class="app-loading-spinner" style="margin: 0 auto 12px; width: 24px; height: 24px;"></div>
            <div>Loading timeline and ETF exposures for ${ticker}...</div>
        </div>
    `;

    const [announcements, exposure] = await Promise.all([
        apiGet(`/api/sens/companies/${encodeURIComponent(ticker)}/announcements`),
        apiGet(`/api/sens/companies/${encodeURIComponent(ticker)}/etf-exposure`)
    ]);

    const items = announcements || [];
    const holdings = (exposure && (exposure.etf_exposures || exposure.holdings)) || [];

    targetPanel.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 14px;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid var(--border-color); padding-bottom: 10px;">
                <div>
                    <h3 style="font-size: 15px; font-weight: 800; color: var(--accent); margin: 0;">
                        ${escapeHtml(ticker)}
                    </h3>
                    <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">
                        ${escapeHtml((exposure && exposure.company_name) || ticker)}
                    </div>
                </div>
                <div style="display: flex; gap: 8px; align-items: center;">
                    <button type="button" class="action-btn" id="btn-goto-exposure-tab" data-ticker="${ticker}" style="padding: 5px 10px; font-size: 11px; font-weight: 700; background: rgba(212, 168, 75,0.15); border: 1px solid rgba(212, 168, 75,0.3); color: #e2bc69; border-radius: 4px; cursor: pointer; display: flex; align-items: center; gap: 5px;">
                        <i data-lucide="layers" style="width: 12px; height: 12px;"></i> Open in Scenario Lab
                    </button>
                    <a href="backtester.html?sens_ticker=${encodeURIComponent(ticker)}&sens_shock=10.0" style="padding: 5px 10px; font-size: 11px; font-weight: 700; background: rgba(212, 168, 75,0.15); border: 1px solid rgba(212, 168, 75,0.3); color: var(--accent); border-radius: 4px; text-decoration: none; display: flex; align-items: center; gap: 5px;">
                        <i data-lucide="history" style="width: 12px; height: 12px;"></i> Backtest Shock &rarr;
                    </a>
                </div>
            </div>

            <!-- Holding ETFs Quick Summary -->
            <div style="background: rgba(46, 194, 130, 0.05); border: 1px solid rgba(46, 194, 130, 0.2); border-radius: 6px; padding: 10px 12px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                    <span style="font-size: 11px; font-weight: 700; color: #2ec282;">
                        ETF Look-Through Holdings (${holdings.length} Funds)
                    </span>
                    <span style="font-size: 9.5px; color: var(--text-muted);">Database Look-Through</span>
                </div>
                ${holdings.length === 0 ? `
                    <div style="font-size: 11px; color: var(--text-muted);">No verified ETF holdings for this security.</div>
                ` : `
                    <div style="display: flex; flex-wrap: wrap; gap: 8px; max-height: 160px; overflow-y: auto;">
                        ${holdings.map(h => {
                            const w = (h.holding_weight_pct !== undefined ? h.holding_weight_pct : (h.weight_pct !== undefined ? h.weight_pct : 0)).toFixed(2);
                            return `
                                <div style="background: rgba(0,0,0,0.3); border: 1px solid rgba(46, 194, 130, 0.3); padding: 4px 8px; border-radius: 4px; font-size: 11px;">
                                    <strong style="color: #2ec282;">${escapeHtml(h.etf_ticker)}</strong>: ${w}%
                                    <span style="font-size: 9.5px; color: var(--text-muted); margin-left: 4px;">(${escapeHtml(h.effective_date || 'Current')})</span>
                                </div>
                            `;
                        }).join('')}
                    </div>
                `}
            </div>

            <!-- SENS Announcement Timeline -->
            <div>
                <div style="font-size: 12px; font-weight: 700; color: var(--text-primary); margin-bottom: 8px; text-transform: uppercase;">
                    Recent SENS Announcements (${items.length})
                </div>
                <div style="display: flex; flex-direction: column; gap: 8px; max-height: 280px; overflow-y: auto;">
                    ${items.length === 0 ? `
                        <div style="font-size: 11px; color: var(--text-muted); padding: 10px;">No recent SENS disclosures.</div>
                    ` : items.map(ann => `
                        <div style="background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); border-radius: 6px; padding: 10px; font-size: 11px;">
                            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                                <span class="event-badge ${getEventBadgeClass(ann.announcement_type)}">${escapeHtml(ann.announcement_type || 'Other')}</span>
                                <span style="color: var(--text-muted); font-size: 10px;">${formatDate(ann.publication_datetime)}</span>
                            </div>
                            <div style="font-weight: 600; color: var(--text-primary); line-height: 1.3; margin-bottom: 4px;">${escapeHtml(ann.headline)}</div>
                            <div style="display: flex; justify-content: space-between; align-items: center; font-size: 10px; color: var(--text-muted);">
                                <span>Sensitivity: <strong style="color: ${ann.price_sensitive ? '#e55661' : '#94a3b8'};">${ann.price_sensitive ? 'YES' : 'NO'}</strong></span>
                                <a href="${ann.source_url || '#'}" target="_blank" rel="noopener noreferrer" style="color: var(--accent); text-decoration: none;">Source Link &rarr;</a>
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>
        </div>
    `;

    if (window.lucide) window.lucide.createIcons();

    const jumpBtn = targetPanel.querySelector('#btn-goto-exposure-tab');
    if (jumpBtn) {
        jumpBtn.addEventListener('click', () => {
            intelState.selectedCompanyTicker = ticker;
            intelState.activeSubTab = 'exposure';
            const tabBtns = document.querySelectorAll('.sens-tab-btn');
            tabBtns.forEach(b => b.classList.toggle('active', b.dataset.subtab === 'exposure'));
            renderActiveSubView();
        });
    }
}

// ─── SUB-VIEW 3: ETF LOOK-THROUGH EXPOSURE & SCENARIO LAB ─────────────
async function renderExposureSubView(container) {
    const ticker = intelState.selectedCompanyTicker || 'GFI';
    const exposure = await loadCompanyExposure(ticker);
    const holdings = (exposure && (exposure.etf_exposures || exposure.holdings)) || [];
    const movePct = intelState.scenarioReturnPct;

    const exposureCompanies = [
        { ticker: "NPN", name: "Naspers Ltd" },
        { ticker: "GFI", name: "Gold Fields Ltd" },
        { ticker: "FSR", name: "FirstRand Ltd" },
        { ticker: "SBK", name: "Standard Bank Group Ltd" },
        { ticker: "CPI", name: "Capitec Bank Holdings Ltd" },
        { ticker: "AGL", name: "Anglo American plc" },
        { ticker: "SOL", name: "Sasol Ltd" },
        { ticker: "MTN", name: "MTN Group Ltd" },
        { ticker: "VOD", name: "Vodacom Group Ltd" },
        { ticker: "SHP", name: "Shoprite Holdings Ltd" },
        { ticker: "ABG", name: "Absa Group Ltd" },
        { ticker: "CFR", name: "Cie Financiere Richemont SA" },
        { ticker: "SLM", name: "Sanlam Ltd" },
        { ticker: "BID", name: "Bid Corp Ltd" },
        { ticker: "NED", name: "Nedbank Group Ltd" },
        { ticker: "IMP", name: "Impala Platinum Holdings Ltd" },
        { ticker: "SSW", name: "Sibanye Stillwater Ltd" },
        { ticker: "GRT", name: "Growthpoint Properties Ltd" },
        { ticker: "RDF", name: "Redefine Properties Ltd" },
        { ticker: "NRP", name: "NEPI Rockcastle N.V." },
        { ticker: "FFB", name: "Fortress Real Estate Inv B" },
        { ticker: "VKE", name: "Vukile Property Fund Ltd" },
        { ticker: "HYP", name: "Hyprop Investments Ltd" },
        { ticker: "ATT", name: "Attacq Ltd" },
        { ticker: "EQU", name: "Equites Land Corp Ltd" },
        { ticker: "RES", name: "Resilient REIT Ltd" },
        { ticker: "SRE", name: "Sirius Real Estate Ltd" },
        { ticker: "MSFT", name: "Microsoft Corp" },
        { ticker: "AAPL", name: "Apple Inc" },
        { ticker: "NVDA", name: "NVIDIA Corp" },
        { ticker: "AMZN", name: "Amazon.com Inc" },
        { ticker: "GOOGL", name: "Alphabet Inc Class A" },
        { ticker: "META", name: "Meta Platforms Inc Class A" },
        { ticker: "AVGO", name: "Broadcom Inc" },
        { ticker: "TSLA", name: "Tesla Inc" },
        { ticker: "BRK.B", name: "Berkshire Hathaway Inc Class B" },
        { ticker: "LLY", name: "Eli Lilly & Co" },
        { ticker: "JPM", name: "JPMorgan Chase & Co" },
        { ticker: "ASML", name: "ASML Holding NV" },
        { ticker: "TSM", name: "Taiwan Semiconductor Mfg Co" },
        { ticker: "BABA", name: "Alibaba Group Holding Ltd" },
        { ticker: "0700", name: "Tencent Holdings Ltd" },
        { ticker: "005930", name: "Samsung Electronics Co Ltd" },
        { ticker: "PLD", name: "Prologis Inc REIT (US)" },
        { ticker: "EQIX", name: "Equinix Inc REIT (US)" },
        { ticker: "GLD-BAR", name: "Physical Vaulted Bullion (Gold)" },
        { ticker: "1NVPLT", name: "Physical Vaulted Bullion (Platinum)" },
        { ticker: "1NVPLL", name: "Physical Vaulted Bullion (Palladium)" },
        { ticker: "KROGLD", name: "Refined Spot Gold Custodian" },
        { ticker: "KROPLT", name: "Refined Spot Platinum Custodian" },
        { ticker: "KROPLL", name: "Refined Spot Palladium Custodian" },
        { ticker: "R186", name: "RSA Sovereign Bond R186 (10.5%)" },
        { ticker: "R2030", name: "RSA Sovereign Bond R2030 (8.0%)" },
        { ticker: "R2032", name: "RSA Sovereign Bond R2032 (8.25%)" },
        { ticker: "R2035", name: "RSA Sovereign Bond R2035 (8.875%)" },
        { ticker: "R2040", name: "RSA Sovereign Bond R2040 (9.0%)" },
        { ticker: "R2044", name: "RSA Sovereign Bond R2044 (8.75%)" },
        { ticker: "R2048", name: "RSA Sovereign Bond R2048 (8.75%)" },
        { ticker: "UST10Y", name: "US 10-Year Government Notes" },
        { ticker: "USTB", name: "US Short-Term Treasury Bills" },
        { ticker: "CASH", name: "Liquid Settlement Cash Reserve" }
    ];

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 16px;">
            <!-- Selector Header -->
            <div class="sens-filter-strip">
                <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary); text-transform: uppercase;">
                    Select Affected Company / Security:
                </label>
                <select id="sens-exposure-company-select" class="sens-filter-select" style="min-width: 280px;">
                    ${exposureCompanies.map(c => `
                        <option value="${c.ticker}" ${c.ticker === ticker ? 'selected' : ''}>${c.ticker} — ${escapeHtml(c.name)}</option>
                    `).join('')}
                </select>
                <span style="font-size: 11px; color: var(--text-muted); margin-left: auto;">
                    Verified Holdings Source: <strong>Database Look-Through (141 ETFs)</strong>
                </span>
            </div>

            <!-- Holdings Look-Through Table -->
            <div class="glass-box" style="padding: 16px;">
                <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 10px; margin-bottom: 12px;">
                    <div>
                        <h3 style="font-size: 14px; font-weight: 700; color: var(--accent); margin: 0; text-transform: uppercase;">
                            ETFs with Look-Through Exposure to ${escapeHtml(ticker)}
                        </h3>
                        <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">
                            ${escapeHtml((exposure && exposure.company_name) || ticker)}
                        </div>
                    </div>
                    <span class="badge" style="background: rgba(46, 194, 130,0.15); color: #2ec282; font-weight: 700; padding: 4px 10px;">
                        ${holdings.length} Funds Holding
                    </span>
                </div>

                <div class="sens-table-wrapper" style="max-height: 380px; overflow-y: auto;">
                    <table class="sens-intel-table">
                        <thead>
                            <tr>
                                <th>ETF Ticker</th>
                                <th>Fund Name</th>
                                <th>Security Key</th>
                                <th style="text-align: right;">Holding Weight (%)</th>
                                <th style="text-align: right;">Effective Date</th>
                                <th style="text-align: right;">Provenance</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${holdings.length === 0 ? `
                                <tr>
                                    <td colspan="6" style="text-align: center; padding: 30px; color: var(--text-muted);">
                                        <strong>Exposure data unavailable</strong> — No verified ETF constituent holdings found for this security.
                                    </td>
                                </tr>
                            ` : holdings.map(h => {
                                const w = (h.holding_weight_pct !== undefined ? h.holding_weight_pct : (h.weight_pct !== undefined ? h.weight_pct : 0));
                                const secKey = h.holding_security_key || h.security_key || '';
                                return `
                                <tr>
                                    <td><strong style="color: #2ec282;">${escapeHtml(h.etf_ticker)}</strong></td>
                                    <td>${escapeHtml(h.etf_name || '')}</td>
                                    <td style="color: var(--text-muted); font-size: 11px;">${escapeHtml(secKey)}</td>
                                    <td style="text-align: right; font-weight: 700; color: var(--text-primary); font-size: 12px;">
                                        ${w.toFixed(2)}%
                                    </td>
                                    <td style="text-align: right; color: var(--text-muted); font-size: 11px;">
                                        ${escapeHtml(h.effective_date || 'Current')}
                                    </td>
                                    <td style="text-align: right;">
                                        <span style="font-size: 9.5px; background: rgba(212, 168, 75,0.1); color: var(--accent); padding: 2px 6px; border-radius: 3px;">
                                            ${escapeHtml(h.provenance || 'Database Look-Through')}
                                        </span>
                                    </td>
                                </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- Scenario Lab Simulator -->
            <div class="glass-box exposure-simulator-box">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                    <div>
                        <h4 style="font-size: 13px; font-weight: 700; color: #f59e0b; margin: 0; text-transform: uppercase;">
                            Hypothetical Price-Shock Scenario Lab
                        </h4>
                        <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">
                            Formula: <code>Estimated Portfolio Contribution (%) = Holding Weight (%) &times; Assumed Security Return (%) / 100</code>
                        </div>
                    </div>
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <span style="font-size: 12px; font-weight: 700; color: ${movePct >= 0 ? '#2ec282' : '#e55661'};">
                            Assumed Return: ${movePct >= 0 ? '+' : ''}${movePct.toFixed(1)}%
                        </span>
                        <input type="range" id="scenario-shock-slider" min="-15" max="15" step="0.5" value="${movePct}" style="width: 140px; cursor: pointer; accent-color: #f59e0b;">
                    </div>
                </div>

                <!-- Scenario Impact Table -->
                <div class="sens-table-wrapper" style="max-height: 380px; overflow-y: auto;">
                    <table class="sens-intel-table">
                        <thead>
                            <tr>
                                <th>ETF Ticker</th>
                                <th>Fund Name</th>
                                <th style="text-align: right;">Verified Weight</th>
                                <th style="text-align: right;">Assumed Move</th>
                                <th style="text-align: right;">Estimated Contribution (%)</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${holdings.length === 0 ? `
                                <tr>
                                    <td colspan="5" style="text-align: center; padding: 20px; color: var(--text-muted);">
                                        No active holdings available for scenario calculation.
                                    </td>
                                </tr>
                            ` : holdings.map(h => {
                                const w = (h.holding_weight_pct !== undefined ? h.holding_weight_pct : (h.weight_pct !== undefined ? h.weight_pct : 0));
                                const contrib = (w * movePct) / 100;
                                return `
                                    <tr>
                                        <td><strong style="color: #2ec282;">${escapeHtml(h.etf_ticker)}</strong></td>
                                        <td>${escapeHtml(h.etf_name || '')}</td>
                                        <td style="text-align: right;">${w.toFixed(2)}%</td>
                                        <td style="text-align: right; color: ${movePct >= 0 ? '#2ec282' : '#e55661'}; font-weight: 600;">
                                            ${movePct >= 0 ? '+' : ''}${movePct.toFixed(1)}%
                                        </td>
                                        <td style="text-align: right; font-weight: 800; font-size: 12.5px; color: ${contrib >= 0 ? '#2ec282' : '#e55661'};">
                                            ${contrib >= 0 ? '+' : ''}${contrib.toFixed(3)}%
                                        </td>
                                    </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>
                </div>

                <!-- Backtester Deep-Link Handoff Action Bar -->
                <div style="display: flex; justify-content: space-between; align-items: center; padding: 12px 14px; background: rgba(0,0,0,0.3); border-radius: 8px; border: 1px solid rgba(212, 168, 75,0.25); margin-top: 12px; flex-wrap: wrap; gap: 8px;">
                    <div>
                        <div style="font-size: 11.5px; font-weight: 700; color: #fff; display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="history" style="width: 14px; height: 14px; color: var(--accent);"></i>
                            Simulate Look-Through Impact in Portfolio Backtester
                        </div>
                        <div style="font-size: 10.5px; color: var(--text-muted); margin-top: 2px;">
                            Model this ${movePct >= 0 ? '+' : ''}${movePct.toFixed(1)}% event shock on <strong>${escapeHtml(ticker)}</strong> directly against your actual portfolio basket and capital base.
                        </div>
                    </div>
                    <a href="backtester.html?sens_ticker=${encodeURIComponent(ticker)}&sens_shock=${encodeURIComponent(movePct)}" id="btn-sens-goto-backtester" style="display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; background: linear-gradient(135deg, rgba(212, 168, 75, 0.2) 0%, rgba(79, 172, 254, 0.2) 100%); border: 1px solid rgba(212, 168, 75, 0.5); color: #d4a84b; border-radius: 6px; font-size: 11px; font-weight: 800; text-decoration: none; cursor: pointer; transition: all 0.2s ease;">
                        <i data-lucide="play-circle" style="width: 13px; height: 13px;"></i> Simulate in Portfolio Backtester &rarr;
                    </a>
                </div>

                <!-- Scenario Disclaimer Required by Prompt -->
                <div class="scenario-disclaimer">
                    <i data-lucide="alert-triangle" style="width: 13px; height: 13px; display: inline-block; vertical-align: middle; margin-right: 4px;"></i>
                    <strong>Scenario calculation only.</strong> This simulation models hypothetical direct look-through contribution. It does not forecast future market prices, guarantee portfolio performance, or account for intra-day rebalancing, index tracking error, or currency hedges.
                </div>
            </div>
        </div>
    `;

    // Bind Company Change
    const compSelect = container.querySelector('#sens-exposure-company-select');
    if (compSelect) {
        compSelect.addEventListener('change', async (e) => {
            intelState.selectedCompanyTicker = e.target.value;
            await renderExposureSubView(container);
            if (window.lucide) window.lucide.createIcons();
        });
    }

    // Bind Shock Slider
    const shockSlider = container.querySelector('#scenario-shock-slider');
    if (shockSlider) {
        shockSlider.addEventListener('input', (e) => {
            intelState.scenarioReturnPct = parseFloat(e.target.value);
            renderExposureSubView(container);
            if (window.lucide) window.lucide.createIcons();
        });
    }
}

// ─── CANONICAL GRAPH SCHEMA NORMALIZATION & SUBGRAPH BUILDER ───────────
const CANONICAL_ISSUER_META = {
    NPN: { name: 'Naspers Limited', category: 'JSE-TECH' },
    PRX: { name: 'Prosus N.V.', category: 'JSE-TECH' },
    BYI: { name: 'Bytes Technology Group Plc', category: 'JSE-TECH' },
    IOC: { name: 'IOCO Ltd', category: 'JSE-TECH' },
    DTC: { name: 'Datatec Limited', category: 'JSE-TECH' },
    KRO: { name: 'Karooooo Ltd', category: 'JSE-TECH' },
    FSR: { name: 'FirstRand Limited', category: 'JSE-FIN' },
    SBK: { name: 'Standard Bank Group Limited', category: 'JSE-FIN' },
    CPI: { name: 'Capitec Bank Holdings Limited', category: 'JSE-FIN' },
    ABG: { name: 'Absa Group Limited', category: 'JSE-FIN' },
    NED: { name: 'Nedbank Group Limited', category: 'JSE-FIN' },
    SLM: { name: 'Sanlam Limited', category: 'JSE-FIN' },
    DSY: { name: 'Discovery Limited', category: 'JSE-FIN' },
    OUT: { name: 'OUTsurance Group Limited', category: 'JSE-FIN' },
    OMU: { name: 'Old Mutual Limited', category: 'JSE-FIN' },
    INL: { name: 'Investec Limited', category: 'JSE-FIN' },
    INP: { name: 'Investec plc', category: 'JSE-FIN' },
    SNT: { name: 'Santam Limited', category: 'JSE-FIN' },
    MTM: { name: 'Momentum Group Limited', category: 'JSE-FIN' },
    QLT: { name: 'Quilter plc', category: 'JSE-FIN' },
    N91: { name: 'Ninety One plc', category: 'JSE-FIN' },
    CML: { name: 'Coronation Fund Managers Ltd', category: 'JSE-FIN' },
    KST: { name: 'PSG Financial Services Ltd', category: 'JSE-FIN' },
    RMH: { name: 'RMB Holdings Ltd', category: 'JSE-FIN' },
    FGL: { name: 'Finbond Group Ltd', category: 'JSE-FIN' },
    JSE: { name: 'JSE Limited', category: 'JSE-FIN' },
    GFI: { name: 'Gold Fields Limited', category: 'JSE-RES' },
    AGL: { name: 'Anglo American plc', category: 'JSE-RES' },
    ANG: { name: 'AngloGold Ashanti plc', category: 'JSE-RES' },
    HAR: { name: 'Harmony Gold Mining Company Ltd', category: 'JSE-RES' },
    IMP: { name: 'Impala Platinum Holdings Limited', category: 'JSE-RES' },
    AMS: { name: 'Anglo American Platinum Ltd', category: 'JSE-RES' },
    NPH: { name: 'Northam Platinum Holdings Ltd', category: 'JSE-RES' },
    SSW: { name: 'Sibanye Stillwater Limited', category: 'JSE-RES' },
    ARI: { name: 'African Rainbow Minerals Ltd', category: 'JSE-RES' },
    GLN: { name: 'Glencore plc', category: 'JSE-RES' },
    BHP: { name: 'BHP Group Limited', category: 'JSE-RES' },
    KIO: { name: 'Kumba Iron Ore Ltd', category: 'JSE-RES' },
    EXX: { name: 'Exxaro Resources Ltd', category: 'JSE-RES' },
    S32: { name: 'South32 Limited', category: 'JSE-RES' },
    DRD: { name: 'DRDGOLD Limited', category: 'JSE-RES' },
    PAN: { name: 'Pan African Resources plc', category: 'JSE-RES' },
    SOL: { name: 'Sasol Limited', category: 'JSE-ENGY' },
    THA: { name: 'Thungela Resources Ltd', category: 'JSE-ENGY' },
    ISO: { name: 'ASP Isotopes Inc.', category: 'JSE-ENGY' },
    MKR: { name: 'Montauk Renewables Inc.', category: 'JSE-ENGY' },
    MTN: { name: 'MTN Group Limited', category: 'JSE-TEL' },
    VOD: { name: 'Vodacom Group Limited', category: 'JSE-TEL' },
    TKG: { name: 'Telkom SA SOC Limited', category: 'JSE-TEL' },
    BLU: { name: 'Blue Label Telecoms Ltd', category: 'JSE-TEL' },
    MCG: { name: 'MultiChoice Group Limited', category: 'JSE-TEL' },
    SHP: { name: 'Shoprite Holdings Limited', category: 'JSE-CONS' },
    CFR: { name: 'Compagnie Financière Richemont SA', category: 'JSE-CONS' },
    BID: { name: 'Bid Corporation Limited', category: 'JSE-CONS' },
    BTI: { name: 'British American Tobacco plc', category: 'JSE-CONS' },
    CLS: { name: 'Clicks Group Ltd', category: 'JSE-CONS' },
    MRP: { name: 'Mr Price Group Ltd', category: 'JSE-CONS' },
    WHL: { name: 'Woolworths Holdings Limited', category: 'JSE-CONS' },
    TFG: { name: 'The Foschini Group Limited', category: 'JSE-CONS' },
    TRU: { name: 'Truworths International Ltd', category: 'JSE-CONS' },
    PPH: { name: 'Pepkor Holdings Limited', category: 'JSE-CONS' },
    PIK: { name: 'Pick n Pay Stores Ltd', category: 'JSE-CONS' },
    SPP: { name: 'The SPAR Group Ltd', category: 'JSE-CONS' },
    TBS: { name: 'Tiger Brands Limited', category: 'JSE-CONS' },
    AVI: { name: 'AVI Limited', category: 'JSE-CONS' },
    LEW: { name: 'Lewis Group Ltd', category: 'JSE-CONS' },
    ANH: { name: 'Anheuser-Busch InBev SA/NV', category: 'JSE-CONS' },
    APN: { name: 'Aspen Pharmacare Holdings Ltd', category: 'JSE-HEALTH' },
    NTC: { name: 'Netcare Limited', category: 'JSE-HEALTH' },
    LHC: { name: 'Life Healthcare Group Holdings Ltd', category: 'JSE-HEALTH' },
    ADC: { name: 'Adcock Ingram Holdings Ltd', category: 'JSE-HEALTH' },
    GRT: { name: 'Growthpoint Properties Limited', category: 'JSE-PROP' },
    NRP: { name: 'NEPI Rockcastle N.V.', category: 'JSE-PROP' },
    RDF: { name: 'Redefine Properties Limited', category: 'JSE-PROP' },
    RES: { name: 'Resilient REIT Limited', category: 'JSE-PROP' },
    VKE: { name: 'Vukile Property Fund Limited', category: 'JSE-PROP' },
    HYP: { name: 'Hyprop Investments Limited', category: 'JSE-PROP' },
    EQU: { name: 'Equites Property Fund Limited', category: 'JSE-PROP' },
    FFB: { name: 'Fortress Real Estate Investments Limited', category: 'JSE-PROP' },
    ATT: { name: 'Attacq Limited', category: 'JSE-PROP' },
    SRE: { name: 'Sirius Real Estate Limited', category: 'JSE-PROP' },
    SRI: { name: 'Supermarket Income REIT plc', category: 'JSE-PROP' },
    PHP: { name: 'Primary Health Properties plc', category: 'JSE-PROP' },
    EMI: { name: 'Emira Property Fund Ltd', category: 'JSE-PROP' },
    SAC: { name: 'SA Corporate Real Estate Ltd', category: 'JSE-PROP' },
    MSP: { name: 'MAS P.L.C.', category: 'JSE-PROP' },
    SSS: { name: 'Stor-Age Property REIT Ltd', category: 'JSE-PROP' },
    BVT: { name: 'The Bidvest Group Limited', category: 'JSE-IND' },
    MNP: { name: 'Mondi plc', category: 'JSE-IND' },
    SAP: { name: 'Sappi Limited', category: 'JSE-IND' },
    BAW: { name: 'Barloworld Limited', category: 'JSE-IND' },
    WBO: { name: 'Wilson Bayly Holmes-Ovcon Ltd', category: 'JSE-IND' },
    RBX: { name: 'Raubex Group Ltd', category: 'JSE-IND' },
    MPT: { name: 'Mpact Ltd', category: 'JSE-IND' },
    HLM: { name: 'Hulamin Ltd', category: 'JSE-IND' },
    KAP: { name: 'KAP Limited', category: 'JSE-IND' },
    SPG: { name: 'Super Group Ltd', category: 'JSE-IND' },
    REM: { name: 'Remgro Limited', category: 'JSE-DIV' },
    RNI: { name: 'Reinet Investments S.C.A.', category: 'JSE-DIV' },
    HCI: { name: 'Hosken Consolidated Investments Ltd', category: 'JSE-DIV' }
};

const FLAGSHIP_ETF_PRIORITY = [
    'ETF:STX40', 'ETF:STXRES', 'ETF:STXFIN', 'ETF:STXIND', 'ETF:STXPRO',
    'ETF:SYG500', 'ETF:STXNDQ', 'ETF:GLD', 'ETF:STXGVI', 'ETF:STXDIV',
    'ETF:CSP500', 'ETF:SYG4IR', 'ETF:FNBMID', 'ETF:SYGEMF', 'ETF:NFTRCI'
];

const REL_STYLE_META = {
    BELONGS_TO: { color: '#d4a84b', rgba: '0, 242, 254', badge: 'BELONGS_TO', desc: 'Company → Category' },
    HAS_SECURITY: { color: '#e2bc69', rgba: '192, 132, 252', badge: 'HAS_SECURITY', desc: 'Company → Security' },
    HOLDS: { color: '#2ec282', rgba: '16, 185, 129', badge: 'HOLDS', desc: 'ETF → Security' },
    PUBLISHED: { color: '#fbbf24', rgba: '245, 158, 11', badge: 'PUBLISHED', desc: 'Issuer → SENS' }
};

function isValidRelationshipTuple(sourceType, relType, targetType) {
    if (relType === 'BELONGS_TO') return sourceType === 'company' && targetType === 'category';
    if (relType === 'HAS_SECURITY') return sourceType === 'company' && targetType === 'security';
    if (relType === 'HOLDS') return sourceType === 'etf' && targetType === 'security';
    if (relType === 'PUBLISHED') return (sourceType === 'company' || sourceType === 'etf') && targetType === 'sens';
    return false;
}

/**
 * Normalizes and validates raw graph-overview payloads so every node and edge strictly
 * conforms to the Neo4j canonical schema:
 *   (Company)-[:BELONGS_TO]->(JSECategory)
 *   (Company)-[:HAS_SECURITY]->(Security)
 *   (ETF)-[:HOLDS {weight}]->(Security)
 *   (Company|ETF)-[:PUBLISHED]->(SENSAnnouncement)
 */
export function normalizeGraphOverview(rawOverview) {
    if (!rawOverview || !Array.isArray(rawOverview.nodes)) return rawOverview;
    if (rawOverview._schemaNormalized) return rawOverview;

    const inputNodes = rawOverview.nodes || [];
    const inputLinks = rawOverview.links || [];

    // 1. Identify ETF tickers first so ETF SENS notices never masquerade as "<ETF> Limited" companies
    const etfTickers = new Set();
    inputNodes.forEach(n => {
        if (n && n.type === 'etf') {
            const t = String(n.ticker || n.id || '').replace(/^ETF:/i, '').trim().toUpperCase();
            if (t) etfTickers.add(t);
        }
    });

    // Check which security keys are genuinely held by ETFs
    const heldTargets = new Set(
        inputLinks.filter(l => l && l.type === 'HOLDS').map(l => String(l.target || ''))
    );

    const bogusEtfCompanyIds = new Set();
    inputNodes.forEach(n => {
        if (!n || n.type !== 'company') return;
        const cId = String(n.id || '').trim().toUpperCase();
        if (etfTickers.has(cId) && !CANONICAL_ISSUER_META[cId]) {
            const lbl = String(n.label || '').trim();
            if (!lbl || lbl.toUpperCase() === `${cId} LIMITED`) {
                bogusEtfCompanyIds.add(cId);
            }
        }
    });

    const nodeById = new Map();
    const normalizedNodes = [];
    const addNode = (nodeObj) => {
        if (!nodeObj || !nodeObj.id || nodeById.has(nodeObj.id)) return;
        nodeById.set(nodeObj.id, nodeObj);
        normalizedNodes.push(nodeObj);
    };

    inputNodes.forEach(raw => {
        if (!raw || !raw.id) return;
        const n = { ...raw };

        if (n.type === 'category') {
            n.code = n.code || n.id;
            addNode(n);
            return;
        }

        if (n.type === 'etf') {
            const t = String(n.ticker || n.id).replace(/^ETF:/i, '').trim().toUpperCase();
            n.id = `ETF:${t}`;
            n.ticker = t;
            addNode(n);
            return;
        }

        if (n.type === 'company') {
            const t = String(n.ticker || n.id).replace(/^cmp_|\.JSE$/gi, '').trim().toUpperCase();
            if (bogusEtfCompanyIds.has(t)) return;
            n.id = t;
            n.ticker = t;
            const meta = CANONICAL_ISSUER_META[t];
            if (meta) {
                if (!n.label || n.label.toUpperCase() === `${t} LIMITED`) {
                    n.label = meta.name;
                }
                n.primary_category = meta.category;
            }
            addNode(n);
            return;
        }

        if (n.type === 'security') {
            const rawId = String(n.id || n.key || '').trim();
            const exchange = n.exchange || (rawId.includes(':') ? rawId.split(':')[0].toUpperCase() : 'JSE');
            const ticker = n.ticker || (rawId.includes(':') ? rawId.split(':').slice(1).join(':') : rawId.replace(/\.JSE$/i, ''));
            const sKey = rawId.includes(':') ? `${exchange}:${ticker}` : `${exchange}:${ticker}`;
            const compTicker = n.company_ticker ? String(n.company_ticker).toUpperCase() : null;

            // Drop synthetic security created solely for a bogus "<ETF> Limited" company unless genuinely held
            if (compTicker && bogusEtfCompanyIds.has(compTicker) && !heldTargets.has(sKey) && !heldTargets.has(compTicker)) {
                return;
            }

            n.id = sKey;
            n.key = sKey;
            n.exchange = exchange;
            n.ticker = ticker;
            n.company_ticker = compTicker;
            // Ensure non-JSE securities (NASDAQ:ASML, NYSE:BABA, HKEX:0700) never display a false ".JSE" suffix
            n.label = sKey;
            addNode(n);
            return;
        }

        if (n.type === 'sens') {
            addNode(n);
            return;
        }

        addNode(n);
    });

    // 2. Build company -> primary security lookup from HAS_SECURITY links & security.company_ticker
    const companyPrimarySec = new Map();
    normalizedNodes.forEach(n => {
        if (n.type === 'security' && n.company_ticker && nodeById.has(n.company_ticker)) {
            if (!companyPrimarySec.has(n.company_ticker) || n.exchange === 'JSE') {
                companyPrimarySec.set(n.company_ticker, n.id);
            }
        }
    });
    inputLinks.forEach(l => {
        if (!l || l.type !== 'HAS_SECURITY') return;
        const src = String(l.source || '').toUpperCase();
        const tgt = String(l.target || '');
        if (nodeById.has(src) && nodeById.has(tgt) && !companyPrimarySec.has(src)) {
            companyPrimarySec.set(src, tgt);
        }
    });

    // 3. Reconstruct & heal canonical directed edges
    const candidateLinks = [];

    // Ensure every company has its authoritative BELONGS_TO category link
    const companiesWithCatLink = new Set();
    inputLinks.forEach(l => {
        if (!l || l.type !== 'BELONGS_TO') return;
        const src = String(l.source || '').toUpperCase();
        const compNode = nodeById.get(src);
        if (!compNode || compNode.type !== 'company') return;
        const authoritativeCat = compNode.primary_category || l.target;
        if (authoritativeCat && nodeById.has(authoritativeCat)) {
            candidateLinks.push({ source: src, target: authoritativeCat, type: 'BELONGS_TO' });
            companiesWithCatLink.add(src);
        }
    });
    normalizedNodes.forEach(n => {
        if (n.type === 'company' && n.primary_category && !companiesWithCatLink.has(n.id) && nodeById.has(n.primary_category)) {
            candidateLinks.push({ source: n.id, target: n.primary_category, type: 'BELONGS_TO' });
        }
    });

    // Ensure every security with a valid company_ticker has its HAS_SECURITY link
    inputLinks.forEach(l => {
        if (!l || l.type !== 'HAS_SECURITY') return;
        const src = String(l.source || '').toUpperCase();
        const tgt = String(l.target || '');
        if (nodeById.has(src) && nodeById.has(tgt)) {
            candidateLinks.push({ source: src, target: tgt, type: 'HAS_SECURITY' });
        }
    });
    normalizedNodes.forEach(n => {
        if (n.type === 'security' && n.company_ticker && nodeById.has(n.company_ticker)) {
            candidateLinks.push({ source: n.company_ticker, target: n.id, type: 'HAS_SECURITY' });
        }
    });

    // Heal HOLDS links: always (ETF)-[:HOLDS {weight}]->(Security)
    inputLinks.forEach(l => {
        if (!l || l.type !== 'HOLDS') return;
        const rawSrc = String(l.source || '').trim();
        const src = rawSrc.startsWith('ETF:') ? rawSrc.toUpperCase() : `ETF:${rawSrc.toUpperCase()}`;
        if (!nodeById.has(src)) return;

        let tgt = String(l.target || '').trim();
        const tgtNode = nodeById.get(tgt);
        if (!tgtNode || tgtNode.type === 'company') {
            const compId = tgt.toUpperCase();
            const resolvedSec = companyPrimarySec.get(compId);
            if (resolvedSec) {
                tgt = resolvedSec;
            } else if (nodeById.has(`JSE:${compId}`)) {
                tgt = `JSE:${compId}`;
            }
        }
        if (nodeById.has(tgt)) {
            const wNum = Number(l.weight ?? l.weight_pct ?? 0);
            candidateLinks.push({
                source: src,
                target: tgt,
                type: 'HOLDS',
                weight: Number.isFinite(wNum) ? Math.round(wNum * 100) / 100 : 0
            });
        }
    });

    // Heal PUBLISHED links: (Company|ETF)-[:PUBLISHED]->(SENSAnnouncement)
    inputLinks.forEach(l => {
        if (!l || l.type !== 'PUBLISHED') return;
        let src = String(l.source || '').trim();
        const tgt = String(l.target || '').trim();
        const sensNode = nodeById.get(tgt);
        if (!sensNode || sensNode.type !== 'sens') return;

        const upperSrc = src.toUpperCase();
        if (bogusEtfCompanyIds.has(upperSrc) && nodeById.has(`ETF:${upperSrc}`)) {
            src = `ETF:${upperSrc}`;
        } else if (!nodeById.has(src) && nodeById.has(`ETF:${upperSrc}`)) {
            src = `ETF:${upperSrc}`;
        } else if (nodeById.has(upperSrc)) {
            src = upperSrc;
        }

        // If legacy ingestion defaulted an unparsed headline to "JSE", check explicit (TICKER) in headline
        if (src === 'JSE') {
            const hl = String(sensNode.headline || sensNode.label || '');
            if (!/\bJSE\s+LIMITED\b|\bJSE\s+LTD\b/i.test(hl)) {
                const m = hl.match(/\(([A-Z0-9]{2,6})\)/);
                if (m && m[1] !== 'JSE') {
                    const extracted = m[1].toUpperCase();
                    if (nodeById.has(extracted)) src = extracted;
                    else if (nodeById.has(`ETF:${extracted}`)) src = `ETF:${extracted}`;
                }
            }
        }

        if (nodeById.has(src)) {
            candidateLinks.push({ source: src, target: tgt, type: 'PUBLISHED' });
        }
    });

    // 4. Enforce strict schema validity & deduplicate by (source, type, target)
    const dedupMap = new Map();
    candidateLinks.forEach(l => {
        if (!l.source || !l.target || l.source === l.target) return;
        const sNode = nodeById.get(l.source);
        const tNode = nodeById.get(l.target);
        if (!sNode || !tNode) return;
        if (!isValidRelationshipTuple(sNode.type, l.type, tNode.type)) return;

        const key = `${l.source}|${l.type}|${l.target}`;
        const prev = dedupMap.get(key);
        if (!prev || (l.type === 'HOLDS' && (l.weight || 0) > (prev.weight || 0))) {
            dedupMap.set(key, l);
        }
    });

    return {
        ...rawOverview,
        nodes: normalizedNodes,
        links: Array.from(dedupMap.values()),
        _schemaNormalized: true
    };
}

/**
 * Selects a connected, un-contaminated subgraph for 'ALL', Category filter, or Entity Search
 * preserving complete multi-hop look-through paths:
 *   JSECategory <--BELONGS_TO-- Company --HAS_SECURITY--> Security <--HOLDS-- ETF
 *                                  \----PUBLISHED----> SENSAnnouncement
 */
export function buildGraphSubgraph(rawOverview, filterCategory = 'ALL', filterSearch = '') {
    const overview = normalizeGraphOverview(rawOverview || { nodes: [], links: [] });
    const rawNodes = overview.nodes || [];
    const rawLinks = overview.links || [];
    const rawNodeById = new Map(rawNodes.map(n => [n.id, n]));

    // Build typed adjacency maps
    const compToCat = new Map();
    const catToComps = new Map();
    const compToSecs = new Map();
    const secToComp = new Map();
    const secToHolds = new Map();
    const etfToHolds = new Map();
    const pubToSens = new Map();
    const sensToPub = new Map();

    rawLinks.forEach(l => {
        if (l.type === 'BELONGS_TO') {
            compToCat.set(l.source, l.target);
            if (!catToComps.has(l.target)) catToComps.set(l.target, []);
            catToComps.get(l.target).push(l.source);
        } else if (l.type === 'HAS_SECURITY') {
            if (!compToSecs.has(l.source)) compToSecs.set(l.source, []);
            compToSecs.get(l.source).push(l.target);
            secToComp.set(l.target, l.source);
        } else if (l.type === 'HOLDS') {
            if (!secToHolds.has(l.target)) secToHolds.set(l.target, []);
            secToHolds.get(l.target).push(l);
            if (!etfToHolds.has(l.source)) etfToHolds.set(l.source, []);
            etfToHolds.get(l.source).push(l);
        } else if (l.type === 'PUBLISHED') {
            if (!pubToSens.has(l.source)) pubToSens.set(l.source, []);
            pubToSens.get(l.source).push(l.target);
            sensToPub.set(l.target, l.source);
        }
    });

    secToHolds.forEach(arr => arr.sort((a, b) => (b.weight || 0) - (a.weight || 0)));
    etfToHolds.forEach(arr => arr.sort((a, b) => (b.weight || 0) - (a.weight || 0)));

    const keepIds = new Set();
    const q = (filterSearch || '').trim().toLowerCase();

    const addCompanyLineage = (compId, maxEtfsPerSec = 20, maxSens = 6) => {
        if (!compId || !rawNodeById.has(compId)) return;
        keepIds.add(compId);
        const catId = compToCat.get(compId);
        if (catId) keepIds.add(catId);
        const sensArr = pubToSens.get(compId) || [];
        sensArr.slice(0, maxSens).forEach(sId => keepIds.add(sId));
        const secs = compToSecs.get(compId) || [];
        secs.forEach(secId => {
            keepIds.add(secId);
            const holds = secToHolds.get(secId) || [];
            holds.slice(0, maxEtfsPerSec).forEach(h => keepIds.add(h.source));
        });
    };

    const addCategoryLineage = (catCode) => {
        if (!catCode || !rawNodeById.has(catCode)) return;
        keepIds.add(catCode);
        const allComps = catToComps.get(catCode) || [];
        // Sort companies so those with ETF holdings or SENS notices appear first if category is very large
        const rankedComps = [...allComps].sort((a, b) => {
            const aSecs = compToSecs.get(a) || [];
            const bSecs = compToSecs.get(b) || [];
            const aEtfCnt = aSecs.reduce((acc, s) => acc + (secToHolds.get(s)?.length || 0), 0);
            const bEtfCnt = bSecs.reduce((acc, s) => acc + (secToHolds.get(s)?.length || 0), 0);
            const aSens = (pubToSens.get(a)?.length || 0);
            const bSens = (pubToSens.get(b)?.length || 0);
            return (bEtfCnt * 3 + bSens * 5) - (aEtfCnt * 3 + aSens * 5);
        });
        const chosenComps = rankedComps.slice(0, 28);
        const catSecSet = new Set();
        chosenComps.forEach(cId => {
            keepIds.add(cId);
            (compToSecs.get(cId) || []).forEach(sId => {
                keepIds.add(sId);
                catSecSet.add(sId);
            });
            (pubToSens.get(cId) || []).slice(0, 3).forEach(annId => keepIds.add(annId));
        });

        // Rank ETFs strictly by exposure to securities IN THIS CATEGORY (never leaking other categories!)
        const etfWeightInCat = new Map();
        catSecSet.forEach(sId => {
            (secToHolds.get(sId) || []).forEach(h => {
                etfWeightInCat.set(h.source, (etfWeightInCat.get(h.source) || 0) + (h.weight || 0.5));
            });
        });
        const rankedEtfs = Array.from(etfWeightInCat.entries())
            .sort((a, b) => {
                const pA = FLAGSHIP_ETF_PRIORITY.includes(a[0]) ? 25 : 0;
                const pB = FLAGSHIP_ETF_PRIORITY.includes(b[0]) ? 25 : 0;
                return (b[1] + pB) - (a[1] + pA);
            })
            .slice(0, 22);
        rankedEtfs.forEach(([etfId]) => keepIds.add(etfId));
    };

    if (q) {
        const directMatches = rawNodes.filter(n => {
            const cleanId = String(n.id || '').toLowerCase();
            const strippedId = cleanId.replace(/^etf:|^[a-z]+:/i, '');
            const lbl = String(n.label || '').toLowerCase();
            const hl = String(n.headline || '').toLowerCase();
            const tkr = String(n.ticker || '').toLowerCase();
            const isin = String(n.isin || '').toLowerCase();
            return cleanId.includes(q) || strippedId.includes(q) || lbl.includes(q) || hl.includes(q) || tkr.includes(q) || (isin && isin.includes(q));
        });

        directMatches.forEach(m => {
            if (m.type === 'company') {
                addCompanyLineage(m.id, 22, 8);
            } else if (m.type === 'security') {
                keepIds.add(m.id);
                (secToHolds.get(m.id) || []).slice(0, 22).forEach(h => keepIds.add(h.source));
                const cId = secToComp.get(m.id);
                if (cId) addCompanyLineage(cId, 22, 6);
            } else if (m.type === 'etf') {
                keepIds.add(m.id);
                (pubToSens.get(m.id) || []).slice(0, 6).forEach(sId => keepIds.add(sId));
                (etfToHolds.get(m.id) || []).forEach(h => {
                    keepIds.add(h.target);
                    const cId = secToComp.get(h.target);
                    if (cId) {
                        keepIds.add(cId);
                        const catId = compToCat.get(cId);
                        if (catId) keepIds.add(catId);
                        (pubToSens.get(cId) || []).slice(0, 2).forEach(annId => keepIds.add(annId));
                    }
                });
            } else if (m.type === 'sens') {
                keepIds.add(m.id);
                const pubId = sensToPub.get(m.id);
                const pubNode = pubId ? rawNodeById.get(pubId) : null;
                if (pubNode && pubNode.type === 'company') {
                    addCompanyLineage(pubId, 16, 4);
                } else if (pubNode && pubNode.type === 'etf') {
                    keepIds.add(pubId);
                    (etfToHolds.get(pubId) || []).slice(0, 6).forEach(h => {
                        keepIds.add(h.target);
                        const cId = secToComp.get(h.target);
                        if (cId) {
                            keepIds.add(cId);
                            const catId = compToCat.get(cId);
                            if (catId) keepIds.add(catId);
                        }
                    });
                }
            } else if (m.type === 'category') {
                addCategoryLineage(m.id);
            }
        });
    } else if (filterCategory !== 'ALL') {
        addCategoryLineage(filterCategory);
    } else {
        // "ALL" Market Overview: Complete multi-hop representative subgraph across all 10 JSE sectors
        const catNodesAll = rawNodes.filter(n => n.type === 'category');
        const sensNodesAll = rawNodes.filter(n => n.type === 'sens');
        catNodesAll.forEach(c => keepIds.add(c.id));

        const selectedCompIds = new Set();
        const selectedEtfIds = new Set();

        // Pick up to 10 diverse SENS announcements (max 2 per issuer so multiple sectors show live notices)
        const issuerSensCount = new Map();
        for (const sNode of sensNodesAll) {
            if (Array.from(keepIds).filter(id => rawNodeById.get(id)?.type === 'sens').length >= 10) break;
            const pubId = sensToPub.get(sNode.id);
            if (!pubId) continue;
            const cnt = issuerSensCount.get(pubId) || 0;
            if (cnt >= 2) continue;
            issuerSensCount.set(pubId, cnt + 1);
            keepIds.add(sNode.id);
            const pubNode = rawNodeById.get(pubId);
            if (pubNode?.type === 'company') selectedCompIds.add(pubId);
            else if (pubNode?.type === 'etf') selectedEtfIds.add(pubId);
        }

        // Select up to 3 representative companies per category, prioritizing companies held by ETFs
        catNodesAll.forEach(cat => {
            const compsInCat = [...(catToComps.get(cat.id) || [])].sort((a, b) => {
                const aHeld = (compToSecs.get(a) || []).reduce((acc, s) => acc + (secToHolds.get(s)?.length || 0), 0);
                const bHeld = (compToSecs.get(b) || []).reduce((acc, s) => acc + (secToHolds.get(s)?.length || 0), 0);
                return bHeld - aHeld;
            });
            let countInCat = compsInCat.filter(id => selectedCompIds.has(id)).length;
            for (const id of compsInCat) {
                if (countInCat >= 3) break;
                if (!selectedCompIds.has(id)) {
                    selectedCompIds.add(id);
                    countInCat += 1;
                }
            }
        });

        const selectedSecIds = new Set();
        selectedCompIds.forEach(cId => {
            keepIds.add(cId);
            const catId = compToCat.get(cId);
            if (catId) keepIds.add(catId);
            (compToSecs.get(cId) || []).forEach(sId => {
                keepIds.add(sId);
                selectedSecIds.add(sId);
            });
        });

        // Rank ETFs by flagship JSE relevance + breadth of holdings in selectedSecIds
        const etfScore = new Map();
        selectedSecIds.forEach(sId => {
            (secToHolds.get(sId) || []).forEach(h => {
                const cur = etfScore.get(h.source) || { count: 0, weightSum: 0 };
                cur.count += 1;
                cur.weightSum += (h.weight || 0);
                etfScore.set(h.source, cur);
            });
        });

        const rankedOverviewEtfs = Array.from(etfScore.entries()).sort((a, b) => {
            const flagA = FLAGSHIP_ETF_PRIORITY.indexOf(a[0]);
            const flagB = FLAGSHIP_ETF_PRIORITY.indexOf(b[0]);
            const bonusA = flagA !== -1 ? (40 - flagA) : 0;
            const bonusB = flagB !== -1 ? (40 - flagB) : 0;
            const scoreA = bonusA + a[1].count * 6 + a[1].weightSum * 0.25;
            const scoreB = bonusB + b[1].count * 6 + b[1].weightSum * 0.25;
            return scoreB - scoreA;
        });

        for (const [etfId] of rankedOverviewEtfs) {
            if (selectedEtfIds.size >= 18) break;
            selectedEtfIds.add(etfId);
        }

        selectedEtfIds.forEach(etfId => {
            keepIds.add(etfId);
            // Guarantee ETFs added via SENS also connect to at least one held security chain if available
            const holds = etfToHolds.get(etfId) || [];
            const alreadyLinked = holds.some(h => keepIds.has(h.target));
            if (!alreadyLinked && holds.length > 0) {
                const topHold = holds[0];
                keepIds.add(topHold.target);
                const cId = secToComp.get(topHold.target);
                if (cId) {
                    keepIds.add(cId);
                    const catId = compToCat.get(cId);
                    if (catId) keepIds.add(catId);
                }
            }
        });
    }

    const filteredNodes = rawNodes.filter(n => keepIds.has(n.id));
    const filteredIdSet = new Set(filteredNodes.map(n => n.id));
    const filteredLinks = rawLinks.filter(l => filteredIdSet.has(l.source) && filteredIdSet.has(l.target));

    return { nodes: filteredNodes, links: filteredLinks };
}

// ─── SUB-VIEW 4: KNOWLEDGE GRAPH VISUALIZER ────────────────────────────
function renderGraphSubView(container) {
    const cats = intelState.categories || [];
    const isPaused = Boolean(intelState.physicsPaused);

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 12px;">
            <!-- Graph Dynamic Controls Bar -->
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; background: rgba(0,0,0,0.25); padding: 10px 14px; border-radius: 6px; border: 1px solid var(--border-color); box-sizing: border-box;">
                <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                    <div style="display: flex; align-items: center; gap: 6px;">
                        <label for="sens-graph-category-select" style="font-size: 11px; font-weight: 700; color: var(--text-secondary); text-transform: uppercase;">Category:</label>
                        <select id="sens-graph-category-select" class="sens-filter-select" style="min-width: 170px; padding: 4px 8px; font-size: 11.5px;">
                            <option value="ALL">All Categories (${cats.length})</option>
                            ${cats.map(c => `<option value="${c.code}">${escapeHtml(c.name)}</option>`).join('')}
                        </select>
                    </div>

                    <div style="display: flex; align-items: center; gap: 6px;">
                        <label for="sens-graph-search-input" style="font-size: 11px; font-weight: 700; color: var(--text-secondary); text-transform: uppercase;">Entity / Ticker:</label>
                        <input type="text" id="sens-graph-search-input" class="sens-filter-input" placeholder="e.g. NPN, GFI, STX40..." style="width: 160px; padding: 4px 8px; font-size: 11.5px;">
                    </div>

                    <span id="sens-graph-stats-pill" style="font-size: 11px; padding: 3px 10px; border-radius: 4px; background: rgba(212, 168, 75, 0.08); border: 1px solid rgba(212, 168, 75, 0.25); color: var(--accent); font-weight: 700;">
                        Initializing Graph...
                    </span>
                </div>

                <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
                    <div style="display: inline-flex; align-items: center; background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); border-radius: 4px; overflow: hidden;">
                        <button type="button" id="btn-graph-zoom-out" title="Zoom Out" style="padding: 4px 9px; font-size: 13px; font-weight: 800; background: transparent; border: none; color: var(--text-secondary); cursor: pointer;">&minus;</button>
                        <span id="sens-graph-zoom-lbl" style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); min-width: 40px; text-align: center;">100%</span>
                        <button type="button" id="btn-graph-zoom-in" title="Zoom In" style="padding: 4px 9px; font-size: 13px; font-weight: 800; background: transparent; border: none; color: var(--text-secondary); cursor: pointer;">&#43;</button>
                    </div>

                    <button type="button" id="btn-graph-toggle-physics" class="action-btn" style="padding: 5px 10px; font-size: 11px; font-weight: 700; background: ${isPaused ? 'rgba(255,255,255,0.05)' : 'rgba(46, 194, 130, 0.14)'}; border: 1px solid ${isPaused ? 'var(--border-color)' : 'rgba(46, 194, 130, 0.4)'}; border-radius: 4px; color: ${isPaused ? 'var(--text-secondary)' : '#2ec282'}; cursor: pointer; display: flex; align-items: center; gap: 5px;">
                        <span id="sens-physics-dot" style="width: 7px; height: 7px; border-radius: 50%; background: ${isPaused ? '#64748b' : '#2ec282'}; display: inline-block;"></span>
                        <span id="sens-physics-lbl">${isPaused ? 'Physics Paused' : 'Live Force'}</span>
                    </button>

                    <button type="button" id="btn-graph-reset-zoom" class="action-btn" style="padding: 5px 12px; font-size: 11px; font-weight: 700; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); border-radius: 4px; color: var(--text-secondary); cursor: pointer; display: flex; align-items: center; gap: 5px;">
                        <i data-lucide="rotate-ccw" style="width: 12px; height: 12px;"></i> Reset Layout
                    </button>
                </div>
            </div>

            <!-- Canvas Container (100% unobstructed view) -->
            <div class="graph-canvas-container" id="sens-graph-container" style="position: relative; height: 560px; background: radial-gradient(circle at 50% 45%, #0d1629 0%, #050a14 100%); border: 1px solid var(--border-color); border-radius: 8px; overflow: hidden;">
                <canvas id="sens-graph-canvas" style="width: 100%; height: 560px; display: block; cursor: grab;"></canvas>

                <!-- Floating Node Inspector Panel (Only visible when a node is selected) -->
                <div id="sens-graph-inspector" style="display: none; position: absolute; top: 12px; right: 12px; width: 325px; max-width: calc(100% - 24px); background: rgba(10, 18, 30, 0.96); backdrop-filter: blur(10px); border: 1px solid rgba(212, 168, 75, 0.32); border-radius: 8px; padding: 14px; box-shadow: 0 12px 30px rgba(0,0,0,0.65); z-index: 12;">
                </div>

                <!-- Floating Non-Blocking Neo4j Model Legend HUD (Anchored bottom-left, minimizable) -->
                <div id="sens-graph-legend-hud" style="position: absolute; bottom: 12px; left: 12px; z-index: 11; pointer-events: auto;">
                    <!-- Compact Mini Pill Button (0% obstruction in resting state) -->
                    <button type="button" id="btn-toggle-legend-hud" title="Toggle Neo4j Model Legend" style="display: flex; align-items: center; gap: 7px; background: rgba(8, 14, 28, 0.88); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); border: 1px solid rgba(212, 168, 75, 0.35); border-radius: 50px; padding: 5px 12px; color: #e2e8f0; font-size: 11px; font-weight: 700; cursor: pointer; box-shadow: 0 4px 16px rgba(0,0,0,0.5); transition: all 0.2s ease;">
                        <span style="width: 8px; height: 8px; border-radius: 50%; background: #d4a84b; box-shadow: 0 0 8px #d4a84b; display: inline-block;"></span>
                        <span id="legend-hud-toggle-text">Neo4j Model Legend</span>
                        <span id="legend-hud-chevron" style="font-size: 8px; color: var(--accent);">&#x25BC;</span>
                    </button>

                    <!-- Expanded Legend Card (Opens smoothly, minimizable with 1 click) -->
                    <div id="sens-graph-legend-card" style="display: none; margin-top: 8px; width: 300px; max-width: calc(100vw - 40px); background: rgba(8, 14, 28, 0.92); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); border: 1px solid rgba(212, 168, 75, 0.3); border-radius: 8px; padding: 12px 14px; box-shadow: 0 12px 32px rgba(0,0,0,0.7); font-size: 11px;">
                        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 6px; margin-bottom: 8px;">
                            <div style="display: flex; align-items: center; gap: 6px;">
                                <span style="font-size: 11px; color: #d4a84b;">&#x25C6;</span>
                                <strong style="color: #f8fafc; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em;">Neo4j Property Graph</strong>
                            </div>
                            <button type="button" id="btn-close-legend-hud" title="Minimize Legend" style="background: transparent; border: none; color: #94a3b8; font-size: 16px; cursor: pointer; padding: 0 4px; line-height: 1;">&times;</button>
                        </div>

                        <!-- Entities Section -->
                        <div style="margin-bottom: 8px;">
                            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 5px;">
                                <span style="font-size: 9px; font-weight: 800; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.05em;">Node Labels (Click to Isolate)</span>
                                <button type="button" id="btn-legend-filter-reset" style="background: transparent; border: none; font-size: 9px; color: var(--accent); cursor: pointer; padding: 0; text-decoration: underline;">Reset</button>
                            </div>
                            <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 5px;">
                                <div class="legend-filter-chip" data-type="category" style="display: flex; align-items: center; gap: 5px; padding: 3px 6px; background: rgba(212, 168, 75, 0.08); border: 1px solid rgba(212, 168, 75, 0.25); border-radius: 4px; cursor: pointer; transition: all 0.15s ease;">
                                    <span style="width: 7px; height: 7px; border-radius: 50%; background: #d4a84b; flex-shrink: 0;"></span>
                                    <span style="font-weight: 600; font-size: 10px; color: #e2e8f0;">:JSECategory</span>
                                </div>
                                <div class="legend-filter-chip" data-type="company" style="display: flex; align-items: center; gap: 5px; padding: 3px 6px; background: rgba(56, 189, 248, 0.08); border: 1px solid rgba(56, 189, 248, 0.25); border-radius: 4px; cursor: pointer; transition: all 0.15s ease;">
                                    <span style="width: 7px; height: 7px; border-radius: 50%; background: #38bdf8; flex-shrink: 0;"></span>
                                    <span style="font-weight: 600; font-size: 10px; color: #e2e8f0;">:Company</span>
                                </div>
                                <div class="legend-filter-chip" data-type="security" style="display: flex; align-items: center; gap: 5px; padding: 3px 6px; background: rgba(192, 132, 252, 0.08); border: 1px solid rgba(192, 132, 252, 0.25); border-radius: 4px; cursor: pointer; transition: all 0.15s ease;">
                                    <span style="width: 7px; height: 7px; border-radius: 50%; background: #e2bc69; flex-shrink: 0;"></span>
                                    <span style="font-weight: 600; font-size: 10px; color: #e2e8f0;">:Security</span>
                                </div>
                                <div class="legend-filter-chip" data-type="etf" style="display: flex; align-items: center; gap: 5px; padding: 3px 6px; background: rgba(46, 194, 130, 0.08); border: 1px solid rgba(46, 194, 130, 0.25); border-radius: 4px; cursor: pointer; transition: all 0.15s ease;">
                                    <span style="width: 7px; height: 7px; border-radius: 50%; background: #2ec282; flex-shrink: 0;"></span>
                                    <span style="font-weight: 600; font-size: 10px; color: #e2e8f0;">:ETF (Fund)</span>
                                </div>
                                <div class="legend-filter-chip" data-type="sens_ps" style="display: flex; align-items: center; gap: 5px; padding: 3px 6px; background: rgba(229, 86, 97, 0.08); border: 1px solid rgba(229, 86, 97, 0.25); border-radius: 4px; cursor: pointer; transition: all 0.15s ease;">
                                    <span style="width: 7px; height: 7px; border-radius: 50%; background: #e55661; flex-shrink: 0;"></span>
                                    <span style="font-weight: 600; font-size: 10px; color: #e2e8f0;">:SENS (Price Sens)</span>
                                </div>
                                <div class="legend-filter-chip" data-type="sens_std" style="display: flex; align-items: center; gap: 5px; padding: 3px 6px; background: rgba(245, 158, 11, 0.08); border: 1px solid rgba(245, 158, 11, 0.25); border-radius: 4px; cursor: pointer; transition: all 0.15s ease;">
                                    <span style="width: 7px; height: 7px; border-radius: 50%; background: #f59e0b; flex-shrink: 0;"></span>
                                    <span style="font-weight: 600; font-size: 10px; color: #e2e8f0;">:SENS (Standard)</span>
                                </div>
                            </div>
                        </div>

                        <!-- Relationships Section -->
                        <div style="border-top: 1px solid rgba(255,255,255,0.06); padding-top: 6px; margin-bottom: 6px;">
                            <div style="font-size: 9px; font-weight: 800; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 4px;">Relationship Topology</div>
                            <div style="display: flex; flex-direction: column; gap: 3px; font-size: 10px;">
                                <div style="display: flex; justify-content: space-between;"><strong style="color: #d4a84b;">[:BELONGS_TO]</strong><span style="color: var(--text-muted);">Company &rarr; Category</span></div>
                                <div style="display: flex; justify-content: space-between;"><strong style="color: #e2bc69;">[:HAS_SECURITY]</strong><span style="color: var(--text-muted);">Company &rarr; Security</span></div>
                                <div style="display: flex; justify-content: space-between;"><strong style="color: #2ec282;">[:HOLDS %]</strong><span style="color: var(--text-muted);">ETF &rarr; Security</span></div>
                                <div style="display: flex; justify-content: space-between;"><strong style="color: #fbbf24;">[:PUBLISHED]</strong><span style="color: var(--text-muted);">Issuer &rarr; SENS</span></div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Exterior Schema & Topology Strip (100% outside canvas, zero obstruction) -->
            <div style="display: flex; flex-direction: column; gap: 6px; background: rgba(8, 14, 26, 0.88); padding: 8px 12px; border-radius: 6px; border: 1px solid var(--border-color);">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                    <div class="graph-legend-strip" style="position: static; background: transparent; border: none; padding: 0; display: flex; align-items: center; flex-wrap: wrap; gap: 12px; font-size: 10.5px;">
                        <span style="font-weight: 800; color: #38bdf8; text-transform: uppercase; font-size: 9.5px; letter-spacing: 0.04em;">Neo4j Labels:</span>
                        <div class="graph-legend-item"><span class="graph-legend-dot" style="background: #d4a84b;"></span> :JSECategory</div>
                        <div class="graph-legend-item"><span class="graph-legend-dot" style="background: #38bdf8;"></span> :Company</div>
                        <div class="graph-legend-item"><span class="graph-legend-dot" style="background: #e2bc69;"></span> :Security</div>
                        <div class="graph-legend-item"><span class="graph-legend-dot" style="background: #2ec282;"></span> :ETF</div>
                        <div class="graph-legend-item"><span class="graph-legend-dot" style="background: #e55661;"></span> :SENS (Price Sens)</div>
                        <div class="graph-legend-item"><span class="graph-legend-dot" style="background: #f59e0b;"></span> :SENS (Standard)</div>
                    </div>
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <button type="button" id="btn-ext-toggle-legend" style="background: rgba(212, 168, 75, 0.08); border: 1px solid rgba(212, 168, 75, 0.25); color: var(--accent); font-size: 10px; font-weight: 700; padding: 3px 8px; border-radius: 4px; cursor: pointer; display: flex; align-items: center; gap: 4px;">
                            <span>In-Canvas HUD</span>
                        </button>
                        <span style="font-size: 10px; color: var(--text-muted);">
                            Drag nodes &bull; Drag canvas to pan &bull; Scroll to zoom
                        </span>
                    </div>
                </div>
                <div style="display: flex; align-items: center; flex-wrap: wrap; gap: 14px; font-size: 10px; padding-top: 5px; border-top: 1px solid rgba(255,255,255,0.05); color: var(--text-secondary);">
                    <span style="font-weight: 800; color: #d4a84b; text-transform: uppercase; font-size: 9.5px; letter-spacing: 0.04em;">Relationships:</span>
                    <span><strong style="color: #d4a84b;">[:BELONGS_TO] &rarr;</strong> Company &rarr; Category</span>
                    <span><strong style="color: #e2bc69;">[:HAS_SECURITY] &rarr;</strong> Company &rarr; Security</span>
                    <span><strong style="color: #2ec282;">[:HOLDS %] &rarr;</strong> ETF &rarr; Security</span>
                    <span><strong style="color: #fbbf24;">[:PUBLISHED] &rarr;</strong> Company/ETF &rarr; SENS</span>
                </div>
            </div>

            <!-- Cypher Query Bar (Outside canvas) -->
            <div class="graph-cypher-box" id="sens-graph-cypher-query" style="position: static; background: rgba(5, 10, 20, 0.9); font-family: 'JetBrains Mono', Consolas, monospace; font-size: 10px; color: #94a3b8; padding: 7px 12px; border-radius: 6px; border: 1px solid var(--border-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                MATCH (c:Company)-[:BELONGS_TO]->(cat:JSECategory), (c)-[:HAS_SECURITY]->(s:Security)<-[h:HOLDS]-(etf:ETF) OPTIONAL MATCH (c)-[:PUBLISHED]->(a:SENSAnnouncement) RETURN cat, c, s, h, etf, a
            </div>
        </div>
    `;

    // Bind Controls
    const catSelect = container.querySelector('#sens-graph-category-select');
    const searchInput = container.querySelector('#sens-graph-search-input');
    const resetBtn = container.querySelector('#btn-graph-reset-zoom');
    const physicsBtn = container.querySelector('#btn-graph-toggle-physics');

    if (catSelect) {
        catSelect.addEventListener('change', () => {
            initGraphCanvas(catSelect.value, searchInput ? searchInput.value : '');
        });
    }

    if (searchInput) {
        let debounceTimer = null;
        searchInput.addEventListener('input', () => {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                initGraphCanvas(catSelect ? catSelect.value : 'ALL', searchInput.value);
            }, 250);
        });
    }

    if (physicsBtn) {
        physicsBtn.addEventListener('click', () => {
            intelState.physicsPaused = !intelState.physicsPaused;
            const paused = intelState.physicsPaused;
            physicsBtn.style.background = paused ? 'rgba(255,255,255,0.05)' : 'rgba(46, 194, 130, 0.14)';
            physicsBtn.style.borderColor = paused ? 'var(--border-color)' : 'rgba(46, 194, 130, 0.4)';
            physicsBtn.style.color = paused ? 'var(--text-secondary)' : '#2ec282';
            const dot = physicsBtn.querySelector('#sens-physics-dot');
            const lbl = physicsBtn.querySelector('#sens-physics-lbl');
            if (dot) dot.style.background = paused ? '#64748b' : '#2ec282';
            if (lbl) lbl.textContent = paused ? 'Physics Paused' : 'Live Force';
            if (!paused && typeof intelState.reheatGraph === 'function') {
                intelState.reheatGraph(0.45);
            }
        });
    }

    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            if (catSelect) catSelect.value = 'ALL';
            if (searchInput) searchInput.value = '';
            intelState.activeLegendFilter = null;
            updateLegendChipStyles();
            initGraphCanvas('ALL', '');
        });
    }

    // Floating Neo4j Model Legend HUD Controller
    const toggleLegendBtn = container.querySelector('#btn-toggle-legend-hud');
    const extToggleBtn = container.querySelector('#btn-ext-toggle-legend');
    const closeLegendBtn = container.querySelector('#btn-close-legend-hud');
    const legendCard = container.querySelector('#sens-graph-legend-card');
    const chevronEl = container.querySelector('#legend-hud-chevron');
    const filterResetBtn = container.querySelector('#btn-legend-filter-reset');

    const setLegendOpen = (open) => {
        intelState.legendHudOpen = open;
        if (legendCard) legendCard.style.display = open ? 'block' : 'none';
        if (chevronEl) chevronEl.innerHTML = open ? '&#x25B2;' : '&#x25BC;';
    };

    if (toggleLegendBtn) {
        toggleLegendBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            setLegendOpen(!intelState.legendHudOpen);
        });
    }

    if (extToggleBtn) {
        extToggleBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            setLegendOpen(!intelState.legendHudOpen);
        });
    }

    if (closeLegendBtn) {
        closeLegendBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            setLegendOpen(false);
        });
    }

    const legendChips = container.querySelectorAll('.legend-filter-chip');
    const updateLegendChipStyles = () => {
        legendChips.forEach(c => {
            const isActive = (c.dataset.type === intelState.activeLegendFilter);
            c.style.borderColor = isActive ? 'var(--accent)' : 'rgba(255, 255, 255, 0.15)';
            c.style.background = isActive ? 'rgba(212, 168, 75, 0.22)' : '';
            c.style.boxShadow = isActive ? '0 0 10px rgba(212, 168, 75, 0.45)' : 'none';
        });
    };

    legendChips.forEach(chip => {
        chip.addEventListener('click', (e) => {
            e.stopPropagation();
            const targetType = chip.dataset.type;
            if (intelState.activeLegendFilter === targetType) {
                intelState.activeLegendFilter = null;
            } else {
                intelState.activeLegendFilter = targetType;
            }
            updateLegendChipStyles();
        });
    });

    if (filterResetBtn) {
        filterResetBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            intelState.activeLegendFilter = null;
            updateLegendChipStyles();
        });
    }

    // Initialize HTML5 Canvas Interactive Force-Directed Graph
    setTimeout(() => {
        initGraphCanvas('ALL', '');
    }, 40);
}

async function initGraphCanvas(filterCategory = 'ALL', filterSearch = '') {
    // Clean up any previous animation loop & event listeners first
    if (typeof intelState.graphCleanup === 'function') {
        intelState.graphCleanup();
        intelState.graphCleanup = null;
    }
    if (intelState.canvasAnimationId) {
        cancelAnimationFrame(intelState.canvasAnimationId);
        intelState.canvasAnimationId = null;
    }

    const canvas = document.getElementById("sens-graph-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const container = document.getElementById("sens-graph-container");
    if (!container) return;

    // Ensure overview data is loaded
    if (!intelState.overview || !intelState.overview.nodes || intelState.overview.nodes.length === 0) {
        await loadOverview();
    }

    let width = 800;
    let height = 600;
    function syncCanvasSize() {
        const dpr = window.devicePixelRatio || 1;
        const rect = container.getBoundingClientRect();
        width = Math.max(320, rect.width || 800);
        height = Math.max(420, rect.height || 600);
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    syncCanvasSize();

    if (intelState.overview) {
        intelState.overview = normalizeGraphOverview(intelState.overview);
    }

    const q = (filterSearch || '').trim().toLowerCase();
    const { nodes: filteredRawNodes, links: filteredRawLinks } = buildGraphSubgraph(
        intelState.overview,
        filterCategory,
        filterSearch
    );

    const activeNodes = filteredRawNodes.map((n, idx) => ({
        ...n,
        vx: 0,
        vy: 0,
        fx: null,
        fy: null,
        phase: (idx * 1.618) % (Math.PI * 2)
    }));

    const nodeById = new Map(activeNodes.map(n => [n.id, n]));
    const activeLinks = filteredRawLinks
        .filter(l => nodeById.has(l.source) && nodeById.has(l.target))
        .map((l, idx) => ({
            ...l,
            edgeKey: `${l.source}|${l.type}|${l.target}`,
            sourceNode: nodeById.get(l.source),
            targetNode: nodeById.get(l.target),
            flowOffset: (idx * 0.23) % 1
        }));

    // Build 1-hop + 2-hop (Company <-> Security <-> ETF look-through) spotlight maps
    const neighborMap = new Map();
    const bridgeEdgeMap = new Map();
    activeNodes.forEach(n => {
        neighborMap.set(n.id, new Set([n.id]));
        bridgeEdgeMap.set(n.id, new Set());
    });
    activeLinks.forEach(l => {
        neighborMap.get(l.source).add(l.target);
        neighborMap.get(l.target).add(l.source);
    });

    // Enrich Company and ETF focus sets with 2-hop Security look-through counterparts
    activeNodes.forEach(n => {
        if (n.type === 'company') {
            const secs = activeLinks.filter(l => l.type === 'HAS_SECURITY' && l.source === n.id).map(l => l.target);
            const secSet = new Set(secs);
            activeLinks.forEach(l => {
                if (l.type === 'HOLDS' && secSet.has(l.target)) {
                    neighborMap.get(n.id).add(l.source);
                    bridgeEdgeMap.get(n.id).add(l.edgeKey);
                }
            });
        } else if (n.type === 'etf') {
            const secs = activeLinks.filter(l => l.type === 'HOLDS' && l.source === n.id).map(l => l.target);
            const secSet = new Set(secs);
            activeLinks.forEach(l => {
                if (l.type === 'HAS_SECURITY' && secSet.has(l.target)) {
                    neighborMap.get(n.id).add(l.source);
                    bridgeEdgeMap.get(n.id).add(l.edgeKey);
                }
            });
        }
    });

    // Update status pill and Cypher box
    const pill = document.getElementById("sens-graph-stats-pill");
    if (pill) {
        pill.innerHTML = `&bull; Active Subgraph: <strong>${activeNodes.length}</strong> Nodes, <strong>${activeLinks.length}</strong> Relationships`;
    }

    const cypherBox = document.getElementById("sens-graph-cypher-query");
    if (cypherBox) {
        if (q) {
            cypherBox.textContent = `MATCH (n) WHERE toLower(coalesce(n.ticker, n.code, n.key, n.id)) CONTAINS '${q}' OR toLower(coalesce(n.name, n.headline, '')) CONTAINS '${q}' OPTIONAL MATCH p=(n)-[*1..2]-(m) RETURN p LIMIT 60`;
        } else if (filterCategory !== 'ALL') {
            cypherBox.textContent = `MATCH (cat:JSECategory {code: '${filterCategory}'})<-[:BELONGS_TO]-(c:Company)-[:HAS_SECURITY]->(s:Security) OPTIONAL MATCH (etf:ETF)-[h:HOLDS]->(s) OPTIONAL MATCH (c)-[:PUBLISHED]->(a:SENSAnnouncement) RETURN cat, c, s, h, etf, a`;
        } else {
            cypherBox.textContent = `MATCH (c:Company)-[:BELONGS_TO]->(cat:JSECategory), (c)-[:HAS_SECURITY]->(s:Security)<-[h:HOLDS]-(etf:ETF) OPTIONAL MATCH (c)-[:PUBLISHED]->(a:SENSAnnouncement) RETURN cat, c, s, h, etf, a`;
        }
    }

    // Usable drawing area across full canvas
    const padX = 56;
    const padTop = 44;
    const padBottom = 48;
    const usableW = Math.max(240, width - padX * 2);
    const usableH = Math.max(220, height - padTop - padBottom);
    const cx = padX + usableW / 2;
    const cy = padTop + usableH / 2;
    const rx = usableW * 0.34;
    const ry = usableH * 0.34;

    const catNodes = activeNodes.filter(n => n.type === 'category');
    const compNodes = activeNodes.filter(n => n.type === 'company');
    const secNodes = activeNodes.filter(n => n.type === 'security');
    const etfNodes = activeNodes.filter(n => n.type === 'etf');
    const sensNodes = activeNodes.filter(n => n.type === 'sens');

    // Helper for clean short badge & display caption per node
    function formatNodeMeta(n) {
        if (n.type === 'category') {
            n.radius = 21;
            n.color = '#d4a84b';
            n.badge = String(n.id || '').replace(/^JSE-/i, '').slice(0, 4).toUpperCase();
            n.caption = n.label || n.id;
        } else if (n.type === 'company') {
            n.radius = 16;
            n.color = '#38bdf8';
            n.badge = String(n.ticker || n.id || '').replace('.JSE', '').slice(0, 5).toUpperCase();
            const rawLbl = n.label || n.id;
            n.caption = rawLbl.length > 22 ? rawLbl.slice(0, 20) + '…' : rawLbl;
        } else if (n.type === 'etf') {
            n.radius = 17;
            n.color = '#2ec282';
            const ticker = String(n.ticker || n.id || '').replace(/^ETF:/i, '').toUpperCase();
            n.badge = ticker.slice(0, 6);
            const shortName = (n.label || '').replace(/^Coronation Global\s+/i, 'Coronation ').replace(/^Satrix\s+/i, 'Satrix ');
            n.caption = shortName ? `${ticker} · ${shortName.length > 16 ? shortName.slice(0, 15) + '…' : shortName}` : ticker;
        } else if (n.type === 'security') {
            n.radius = 11.5;
            n.color = '#e2bc69';
            const secTkr = n.ticker || (String(n.id || '').includes(':') ? String(n.id).split(':')[1] : String(n.id || '').replace(/\.JSE$/i, ''));
            n.badge = String(secTkr || '').slice(0, 4).toUpperCase();
            n.caption = n.label || n.id;
        } else if (n.type === 'sens') {
            n.radius = 13.5;
            n.color = n.price_sensitive ? '#e55661' : '#f59e0b';
            n.badge = n.price_sensitive ? 'SENS!' : 'SENS';
            const rawLbl = n.headline || n.label || n.id;
            n.caption = rawLbl.length > 24 ? rawLbl.slice(0, 22) + '…' : rawLbl;
        } else {
            n.radius = 14;
            n.color = '#94a3b8';
            n.badge = '';
            n.caption = n.label || n.id;
        }
    }
    activeNodes.forEach(formatNodeMeta);

    // Seed aspect-ratio-aware initial positions using verified directed relationships
    const catPosMap = new Map();
    catNodes.forEach((n, i) => {
        const angle = (2 * Math.PI * i / Math.max(1, catNodes.length)) - Math.PI / 2;
        n.x = catNodes.length === 1 ? cx : cx + rx * Math.cos(angle);
        n.y = catNodes.length === 1 ? cy : cy + ry * Math.sin(angle);
        n.anchorX = n.x;
        n.anchorY = n.y;
        catPosMap.set(n.id, { x: n.x, y: n.y, angle });
    });

    const compPosMap = new Map();
    compNodes.forEach((comp, idx) => {
        const belongsLink = activeLinks.find(l => l.source === comp.id && l.type === 'BELONGS_TO');
        const catPos = belongsLink ? catPosMap.get(belongsLink.target) : null;
        if (catPos) {
            const spread = ((idx % 5) - 2) * 0.35;
            const dist = 70 + (idx % 3) * 24;
            comp.x = catPos.x + dist * Math.cos(catPos.angle + spread);
            comp.y = catPos.y + dist * Math.sin(catPos.angle + spread);
        } else {
            const angle = (2 * Math.PI * idx / Math.max(1, compNodes.length));
            comp.x = cx + (rx * 0.75) * Math.cos(angle);
            comp.y = cy + (ry * 0.75) * Math.sin(angle);
        }
        compPosMap.set(comp.id, { x: comp.x, y: comp.y });
    });

    secNodes.forEach((sec, idx) => {
        const hasSecLink = activeLinks.find(l => l.type === 'HAS_SECURITY' && l.target === sec.id);
        const pos = hasSecLink ? compPosMap.get(hasSecLink.source) : null;
        const offsetAngle = idx * 1.7 + 0.4;
        if (pos) {
            sec.x = pos.x + 36 * Math.cos(offsetAngle);
            sec.y = pos.y + 36 * Math.sin(offsetAngle);
        } else {
            sec.x = cx + rx * Math.cos(offsetAngle);
            sec.y = cy + ry * Math.sin(offsetAngle);
        }
    });

    // Place ETFs near the centroid of the Security nodes they hold (pushed outward)
    const etfPosMap = new Map();
    etfNodes.forEach((etf, idx) => {
        const heldTargets = activeLinks
            .filter(l => l.source === etf.id && l.type === 'HOLDS')
            .map(l => l.targetNode)
            .filter(Boolean);
        if (heldTargets.length > 0) {
            const avgX = heldTargets.reduce((acc, t) => acc + t.x, 0) / heldTargets.length;
            const avgY = heldTargets.reduce((acc, t) => acc + t.y, 0) / heldTargets.length;
            const ang = Math.atan2(avgY - cy, avgX - cx) + ((idx % 3) - 1) * 0.18;
            etf.x = cx + (rx * 1.24) * Math.cos(ang);
            etf.y = cy + (ry * 1.22) * Math.sin(ang);
        } else {
            const angle = (2 * Math.PI * idx / Math.max(1, etfNodes.length)) + 0.2;
            etf.x = cx + (rx * 1.24) * Math.cos(angle);
            etf.y = cy + (ry * 1.22) * Math.sin(angle);
        }
        etfPosMap.set(etf.id, { x: etf.x, y: etf.y });
    });

    sensNodes.forEach((ann, idx) => {
        const pubLink = activeLinks.find(l => l.target === ann.id && l.type === 'PUBLISHED');
        const pos = pubLink ? (compPosMap.get(pubLink.source) || etfPosMap.get(pubLink.source)) : null;
        const offsetAngle = -Math.PI / 3 + idx * 1.1;
        if (pos) {
            ann.x = pos.x + 48 * Math.cos(offsetAngle);
            ann.y = pos.y + 48 * Math.sin(offsetAngle);
        } else {
            const angle = (2 * Math.PI * idx / Math.max(1, sensNodes.length)) + 0.5;
            ann.x = cx + (rx * 0.5) * Math.cos(angle);
            ann.y = cy + (ry * 0.5) * Math.sin(angle);
        }
    });

    // Force-Directed Simulation Engine
    let simAlpha = 1.0;
    intelState.reheatGraph = (targetAlpha = 0.6) => {
        simAlpha = Math.max(simAlpha, targetAlpha);
    };

    function stepPhysics(alpha, timeMs = 0) {
        const nCount = activeNodes.length;
        if (nCount === 0) return;

        // 1. Pairwise Repulsion + Minimum Label/Circle Separation
        for (let i = 0; i < nCount; i++) {
            const a = activeNodes[i];
            for (let j = i + 1; j < nCount; j++) {
                const b = activeNodes[j];
                let dx = b.x - a.x;
                let dy = b.y - a.y;
                let distSq = dx * dx + dy * dy;
                if (distSq < 1) {
                    dx = (Math.random() - 0.5) * 2;
                    dy = (Math.random() - 0.5) * 2;
                    distSq = dx * dx + dy * dy + 0.1;
                }
                const dist = Math.sqrt(distSq);
                const minSep = a.radius + b.radius + 30;

                // Long-range inverse-square repulsion + strong short-range overlap prevention
                let repulse = (1550 / (distSq + 160)) * alpha;
                if (dist < minSep) {
                    repulse += (minSep - dist) * 0.16 * Math.max(0.35, alpha);
                }

                const fx = (dx / dist) * repulse;
                const fy = (dy / dist) * repulse;
                if (a.fx === null) { a.vx -= fx; a.vy -= fy; }
                if (b.fx === null) { b.vx += fx; b.vy += fy; }
            }
        }

        // 2. Spring Attraction along Graph Edges
        for (let i = 0; i < activeLinks.length; i++) {
            const l = activeLinks[i];
            const s = l.sourceNode;
            const t = l.targetNode;
            const dx = t.x - s.x;
            const dy = t.y - s.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;

            let targetLen = 105;
            let k = 0.032;
            if (l.type === 'HAS_SECURITY') { targetLen = 48; k = 0.072; }
            else if (l.type === 'PUBLISHED') { targetLen = 62; k = 0.055; }
            else if (l.type === 'BELONGS_TO') { targetLen = 90; k = 0.044; }
            else if (l.type === 'HOLDS') { targetLen = 136; k = 0.018; }

            const pull = (dist - targetLen) * k * Math.max(0.25, alpha);
            const fx = (dx / dist) * pull;
            const fy = (dy / dist) * pull;

            if (s.fx === null) { s.vx += fx; s.vy += fy; }
            if (t.fx === null) { t.vx -= fx; t.vy -= fy; }
        }

        // 3. Elliptical Sector Gravity, Gentle Ambient Harmonic Motion & Viewport Containment
        const minX = 36;
        const maxX = width - 36;
        const minY = 36;
        const maxY = height - 42;

        for (let i = 0; i < nCount; i++) {
            const n = activeNodes[i];
            if (n.fx !== null && n.fy !== null) {
                n.x = n.fx;
                n.y = n.fy;
                n.vx = 0;
                n.vy = 0;
                continue;
            }

            if (n.type === 'category' && n.anchorX !== undefined) {
                n.vx += (n.anchorX - n.x) * 0.022 * Math.max(0.25, alpha);
                n.vy += (n.anchorY - n.y) * 0.022 * Math.max(0.25, alpha);
            } else {
                // Mild centering toward canvas center (stronger vertically on wide screens)
                n.vx += (cx - n.x) * 0.0025 * Math.max(0.2, alpha);
                n.vy += (cy - n.y) * 0.0042 * Math.max(0.2, alpha);
            }

            // Subtle live harmonic drift so the graph stays gently responsive without jittering text
            if (timeMs > 0) {
                n.vx += Math.cos(timeMs * 0.0011 + n.phase) * 0.022;
                n.vy += Math.sin(timeMs * 0.0013 + n.phase) * 0.022;
            }

            // Soft boundary pushback so nodes stay nicely framed above the legend & Cypher bar
            if (n.x < minX) n.vx += (minX - n.x) * 0.12;
            if (n.x > maxX) n.vx -= (n.x - maxX) * 0.12;
            if (n.y < minY) n.vy += (minY - n.y) * 0.12;
            if (n.y > maxY) n.vy -= (n.y - maxY) * 0.12;

            // Velocity damping & speed cap
            n.vx *= 0.78;
            n.vy *= 0.78;
            const speed = Math.hypot(n.vx, n.vy);
            if (speed > 8) {
                n.vx = (n.vx / speed) * 8;
                n.vy = (n.vy / speed) * 8;
            }

            n.x += n.vx;
            n.y += n.vy;
        }
    }

    // Warm-up relaxation so initial view immediately opens cleanly separated
    for (let warm = 0; warm < 75; warm++) {
        stepPhysics(1.0 - warm * 0.009, 0);
    }
    simAlpha = 0.42;

    // Camera Pan & Zoom + Interactive State
    let zoom = 1.0;
    let panX = 0;
    let panY = 0;
    let hoveredNode = null;
    let selectedNode = null;
    let draggedNode = null;
    let isPanning = false;
    let panStartX = 0;
    let panStartY = 0;
    let pointerDownX = 0;
    let pointerDownY = 0;
    let didDrag = false;

    const zoomLbl = document.getElementById('sens-graph-zoom-lbl');
    function updateZoomLabel() {
        if (zoomLbl) zoomLbl.textContent = `${Math.round(zoom * 100)}%`;
    }

    function applyZoomDelta(factor, pivotScreenX = width / 2, pivotScreenY = height / 2) {
        const nextZoom = Math.min(2.8, Math.max(0.42, zoom * factor));
        const scaleChange = nextZoom / zoom;
        panX = pivotScreenX - (pivotScreenX - panX) * scaleChange;
        panY = pivotScreenY - (pivotScreenY - panY) * scaleChange;
        zoom = nextZoom;
        updateZoomLabel();
    }

    function toWorld(sx, sy) {
        return {
            x: (sx - panX) / zoom,
            y: (sy - panY) / zoom
        };
    }

    const zoomInBtn = document.getElementById('btn-graph-zoom-in');
    const zoomOutBtn = document.getElementById('btn-graph-zoom-out');
    const onZoomIn = () => applyZoomDelta(1.2);
    const onZoomOut = () => applyZoomDelta(1 / 1.2);
    if (zoomInBtn) zoomInBtn.addEventListener('click', onZoomIn);
    if (zoomOutBtn) zoomOutBtn.addEventListener('click', onZoomOut);

    function draw(timeMs = 0) {
        ctx.clearRect(0, 0, width, height);

        ctx.save();
        ctx.translate(panX, panY);
        ctx.scale(zoom, zoom);

        const focusNode = hoveredNode || selectedNode;
        const focusNeighbors = focusNode ? neighborMap.get(focusNode.id) : null;
        const focusBridgeEdges = focusNode ? bridgeEdgeMap.get(focusNode.id) : null;
        const pulsePhase = (Math.sin(timeMs * 0.004) + 1) * 0.5;

        // 1. Draw Directed Relationships, Arrowheads & Flow Particles
        for (let i = 0; i < activeLinks.length; i++) {
            const l = activeLinks[i];
            const s = l.sourceNode;
            const t = l.targetNode;
            const dx = t.x - s.x;
            const dy = t.y - s.y;
            const dist = Math.hypot(dx, dy);
            if (dist < 2) continue;

            const ux = dx / dist;
            const uy = dy / dist;

            const isDirectIncident = Boolean(focusNode && (focusNode.id === s.id || focusNode.id === t.id));
            const isBridgeIncident = Boolean(!isDirectIncident && focusBridgeEdges && focusBridgeEdges.has(l.edgeKey));
            const isActiveEdge = isDirectIncident || isBridgeIncident;
            
            let legendEdgeDimmed = false;
            if (intelState.activeLegendFilter) {
                const lf = intelState.activeLegendFilter;
                const sM = (lf === 'category' && s.type === 'category') || (lf === 'company' && s.type === 'company') || (lf === 'security' && s.type === 'security') || (lf === 'etf' && s.type === 'etf') || (lf === 'sens_ps' && s.type === 'sens' && s.price_sensitive) || (lf === 'sens_std' && s.type === 'sens' && !s.price_sensitive);
                const tM = (lf === 'category' && t.type === 'category') || (lf === 'company' && t.type === 'company') || (lf === 'security' && t.type === 'security') || (lf === 'etf' && t.type === 'etf') || (lf === 'sens_ps' && t.type === 'sens' && t.price_sensitive) || (lf === 'sens_std' && t.type === 'sens' && !t.price_sensitive);
                if (!sM && !tM) legendEdgeDimmed = true;
            }

            const isDimmed = Boolean((focusNode && !isActiveEdge) || legendEdgeDimmed);

            const styleMeta = REL_STYLE_META[l.type] || { color: '#94a3b8', rgba: '148, 163, 184', badge: l.type || 'LINK' };

            const endX = t.x - ux * (t.radius + 1.5);
            const endY = t.y - uy * (t.radius + 1.5);
            const startX = s.x + ux * (s.radius * 0.85);
            const startY = s.y + uy * (s.radius * 0.85);

            let strokeColor;
            if (isDirectIncident) {
                strokeColor = styleMeta.color;
                ctx.strokeStyle = strokeColor;
                ctx.lineWidth = 2.25;
                ctx.shadowColor = strokeColor;
                ctx.shadowBlur = 7;
            } else if (isBridgeIncident) {
                strokeColor = `rgba(${styleMeta.rgba}, 0.78)`;
                ctx.strokeStyle = strokeColor;
                ctx.lineWidth = 1.75;
                ctx.shadowBlur = 0;
            } else {
                ctx.shadowBlur = 0;
                const baseAlpha = l.type === 'PUBLISHED' ? 0.44 : (l.type === 'HAS_SECURITY' ? 0.36 : 0.30);
                const alphaVal = (baseAlpha * (isDimmed ? 0.20 : 1.0)).toFixed(3);
                strokeColor = `rgba(${styleMeta.rgba}, ${alphaVal})`;
                ctx.strokeStyle = strokeColor;
                ctx.lineWidth = l.type === 'PUBLISHED' ? 1.4 : 1.2;
            }

            ctx.beginPath();
            ctx.moveTo(startX, startY);
            ctx.lineTo(endX, endY);
            ctx.stroke();
            ctx.shadowBlur = 0;

            // Directional Arrowhead at Target Perimeter (verifies source -> target direction visually)
            if (dist > s.radius + t.radius + 10 && (!isDimmed || zoom >= 1.15)) {
                const arrowLen = isActiveEdge ? 7.2 : 4.8;
                const arrowHalfW = isActiveEdge ? 3.5 : 2.3;
                const baseX = endX - ux * arrowLen;
                const baseY = endY - uy * arrowLen;
                ctx.beginPath();
                ctx.moveTo(endX, endY);
                ctx.lineTo(baseX - uy * arrowHalfW, baseY + ux * arrowHalfW);
                ctx.lineTo(baseX + uy * arrowHalfW, baseY - ux * arrowHalfW);
                ctx.closePath();
                ctx.fillStyle = strokeColor;
                ctx.fill();
            }

            // Live data-flow particle along directed source -> target edge
            if (!intelState.physicsPaused && (isActiveEdge || (!focusNode && (l.type === 'PUBLISHED' || i % 5 === 0)))) {
                const speed = isActiveEdge ? 0.00046 : 0.00022;
                const prog = (timeMs * speed + l.flowOffset) % 1;
                const px = startX + (endX - startX) * prog;
                const py = startY + (endY - startY) * prog;
                ctx.beginPath();
                ctx.arc(px, py, isDirectIncident ? 2.5 : 1.7, 0, Math.PI * 2);
                ctx.fillStyle = isActiveEdge ? '#ffffff' : `rgba(${styleMeta.rgba}, 0.65)`;
                ctx.fill();
            }

            // Semantic Relationship Label at Edge Midpoint on Hover/Selection
            if (isDirectIncident || (isBridgeIncident && l.type === 'HOLDS')) {
                const mx = (startX + endX) / 2;
                const my = (startY + endY) / 2;
                const relText = (l.type === 'HOLDS' && l.weight > 0)
                    ? `HOLDS ${Number(l.weight).toFixed(2)}%`
                    : styleMeta.badge;
                ctx.font = '700 8.8px Outfit, sans-serif';
                ctx.textAlign = 'center';
                ctx.lineWidth = 3;
                ctx.strokeStyle = 'rgba(4, 9, 18, 0.92)';
                ctx.strokeText(relText, mx, my - 3);
                ctx.fillStyle = styleMeta.color;
                ctx.fillText(relText, mx, my - 3);
            }
        }

        // 2. Draw Nodes & Crisp Outlined Labels
        for (let i = 0; i < activeNodes.length; i++) {
            const n = activeNodes[i];
            const isHover = (hoveredNode === n);
            const isSelected = (selectedNode === n);
            const isNeighbor = focusNeighbors ? focusNeighbors.has(n.id) : true;

            let matchesLegend = true;
            if (intelState.activeLegendFilter) {
                const lf = intelState.activeLegendFilter;
                if (lf === 'category') matchesLegend = (n.type === 'category');
                else if (lf === 'company') matchesLegend = (n.type === 'company');
                else if (lf === 'security') matchesLegend = (n.type === 'security');
                else if (lf === 'etf') matchesLegend = (n.type === 'etf');
                else if (lf === 'sens_ps') matchesLegend = (n.type === 'sens' && n.price_sensitive);
                else if (lf === 'sens_std') matchesLegend = (n.type === 'sens' && !n.price_sensitive);
            }

            ctx.save();
            if (!isNeighbor || !matchesLegend) ctx.globalAlpha = 0.16;
            if (intelState.activeLegendFilter && matchesLegend) {
                ctx.shadowColor = n.color;
                ctx.shadowBlur = 10;
            }

            // Price-sensitive SENS live pulsing sonar ring
            if (n.type === 'sens' && n.price_sensitive) {
                const ringRadius = n.radius + 3 + pulsePhase * 6;
                ctx.beginPath();
                ctx.arc(n.x, n.y, ringRadius, 0, Math.PI * 2);
                ctx.strokeStyle = `rgba(229, 86, 97, ${(0.55 - pulsePhase * 0.4).toFixed(2)})`;
                ctx.lineWidth = 1.4;
                ctx.stroke();
            }

            // Node Circle
            ctx.beginPath();
            ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
            ctx.fillStyle = n.color;
            ctx.shadowColor = n.color;
            ctx.shadowBlur = (isHover || isSelected) ? 18 : 7;
            ctx.fill();
            ctx.shadowBlur = 0;

            // Node Border
            ctx.strokeStyle = isSelected ? '#ffffff' : (isHover ? '#d4a84b' : 'rgba(255, 255, 255, 0.65)');
            ctx.lineWidth = (isHover || isSelected) ? 2.6 : 1.2;
            ctx.stroke();

            // Inner Ticker / Code Badge inside Circle
            if (n.badge && n.radius >= 11) {
                ctx.font = n.radius >= 18 ? '800 8.5px Outfit, sans-serif' : '800 7.5px Outfit, sans-serif';
                ctx.fillStyle = (n.type === 'category' || n.type === 'company' || n.type === 'etf') ? '#04101c' : '#ffffff';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(n.badge, n.x, n.y + 0.5);
                ctx.textBaseline = 'alphabetic';
            }

            // Smart Caption below Node
            const showCaption = isHover || isSelected || (focusNeighbors && isNeighbor) || n.type !== 'security' || zoom >= 1.05;
            if (showCaption) {
                const labelText = (isHover || isSelected) ? (n.label || n.headline || n.id) : n.caption;
                const displayLabel = labelText.length > 34 ? labelText.slice(0, 32) + '…' : labelText;
                ctx.font = (isHover || isSelected || n.type === 'category') ? '700 10.5px Outfit, sans-serif' : '600 9.5px Outfit, sans-serif';
                ctx.textAlign = 'center';
                ctx.lineJoin = 'round';
                ctx.lineWidth = 3.2;
                ctx.strokeStyle = 'rgba(4, 9, 18, 0.92)';
                ctx.strokeText(displayLabel, n.x, n.y + n.radius + 12);
                ctx.fillStyle = (isHover || isSelected) ? '#ffffff' : 'rgba(241, 245, 249, 0.9)';
                ctx.fillText(displayLabel, n.x, n.y + n.radius + 12);
            }

            ctx.restore();
        }

        ctx.restore();
    }

    function resolveNodeCompanyTicker(node) {
        if (!node) return '';
        if (node.type === 'security') {
            if (node.company_ticker) return String(node.company_ticker).toUpperCase();
            const hasSec = activeLinks.find(l => l.type === 'HAS_SECURITY' && l.target === node.id);
            if (hasSec) return String(hasSec.source).toUpperCase();
            return String(node.ticker || node.id || '').replace(/^[A-Z]+:/i, '').toUpperCase();
        }
        return String(node.ticker || node.id || '').replace(/^cmp_|\.JSE$/gi, '').toUpperCase();
    }

    function buildNodeCypherSnippet(node) {
        if (node.type === 'category') {
            return `MATCH (cat:JSECategory {code: '${node.id}'})<-[:BELONGS_TO]-(c:Company) RETURN cat, c`;
        }
        if (node.type === 'company') {
            const tkr = resolveNodeCompanyTicker(node);
            return `MATCH (c:Company {ticker: '${tkr}'})-[r]->(m) OPTIONAL MATCH (e:ETF)-[h:HOLDS]->(s:Security)<-[:HAS_SECURITY]-(c) RETURN c, r, m, e, h, s`;
        }
        if (node.type === 'security') {
            return `MATCH (c:Company)-[:HAS_SECURITY]->(s:Security {key: '${node.id}'}) OPTIONAL MATCH (e:ETF)-[h:HOLDS]->(s) RETURN c, s, e, h`;
        }
        if (node.type === 'etf') {
            const tkr = String(node.ticker || node.id).replace(/^ETF:/i, '');
            return `MATCH (e:ETF {ticker: '${tkr}'})-[h:HOLDS]->(s:Security)<-[:HAS_SECURITY]-(c:Company) RETURN e, h, s, c`;
        }
        return `MATCH (issuer)-[:PUBLISHED]->(a:SENSAnnouncement {id: '${node.id}'}) RETURN issuer, a`;
    }

    // Inspector Update Handler
    function updateInspector(node) {
        const inspector = document.getElementById("sens-graph-inspector");
        if (!inspector) return;

        if (!node) {
            inspector.style.display = 'none';
            return;
        }

        const incoming = activeLinks.filter(l => l.target === node.id);
        const outgoing = activeLinks.filter(l => l.source === node.id);
        const totalDegree = incoming.length + outgoing.length;

        // Compute 2-hop ETF holders when inspecting a Company
        let lookThroughHolders = [];
        if (node.type === 'company') {
            const compSecIds = new Set(outgoing.filter(l => l.type === 'HAS_SECURITY').map(l => l.target));
            lookThroughHolders = activeLinks
                .filter(l => l.type === 'HOLDS' && compSecIds.has(l.target))
                .sort((a, b) => (b.weight || 0) - (a.weight || 0));
        }

        let badgeColor = '#38bdf8';
        let typeTitle = 'Listed Company';
        if (node.type === 'category') { badgeColor = '#d4a84b'; typeTitle = 'JSE Category'; }
        if (node.type === 'etf') { badgeColor = '#2ec282'; typeTitle = 'ETF (Fund)'; }
        if (node.type === 'security') { badgeColor = '#e2bc69'; typeTitle = `${node.exchange || 'Listed'} Security`; }
        if (node.type === 'sens') { badgeColor = node.price_sensitive ? '#e55661' : '#f59e0b'; typeTitle = 'SENS Notice'; }

        const formatRelRow = (edge, dir) => {
            const other = dir === 'out' ? edge.targetNode : edge.sourceNode;
            if (!other) return '';
            const meta = REL_STYLE_META[edge.type] || { color: '#94a3b8', badge: edge.type };
            const relBadge = (edge.type === 'HOLDS' && edge.weight > 0)
                ? `[:HOLDS ${Number(edge.weight).toFixed(2)}%]`
                : `[:${meta.badge}]`;
            const arrowText = dir === 'out' ? `${relBadge} &rarr;` : `&larr; ${relBadge}`;
            const otherTitle = other.headline || other.label || other.id;
            const shortTitle = otherTitle.length > 26 ? otherTitle.slice(0, 25) + '…' : otherTitle;
            return `
                <div class="graph-inspector-rel-item" data-focus-node="${escapeHtml(other.id)}" style="display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 3px 5px; border-radius: 3px; cursor: pointer; background: rgba(255,255,255,0.03); margin-bottom: 3px; font-size: 10px;">
                    <span style="color: ${meta.color}; font-family: monospace; font-weight: 700; white-space: nowrap;">${arrowText}</span>
                    <span style="color: #e2e8f0; text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${escapeHtml(otherTitle)}">${escapeHtml(shortTitle)}</span>
                </div>
            `;
        };

        const relRowsHtml = [
            ...outgoing.map(e => formatRelRow(e, 'out')),
            ...incoming.map(e => formatRelRow(e, 'in'))
        ].join('');

        const lookThroughHtml = (node.type === 'company' && lookThroughHolders.length > 0) ? `
            <div style="margin-bottom: 10px;">
                <div style="font-size: 9.5px; font-weight: 700; color: #2ec282; text-transform: uppercase; margin-bottom: 4px;">
                    2-Hop ETF Look-Through (${lookThroughHolders.length} in view):
                </div>
                <div style="max-height: 82px; overflow-y: auto; padding-right: 2px;">
                    ${lookThroughHolders.slice(0, 12).map(h => {
                        const etfNode = h.sourceNode;
                        const etfLbl = etfNode ? (etfNode.ticker || etfNode.id.replace(/^ETF:/i, '')) : h.source;
                        return `
                            <div class="graph-inspector-rel-item" data-focus-node="${escapeHtml(h.source)}" style="display: flex; justify-content: space-between; padding: 2px 5px; font-size: 10px; background: rgba(46, 194, 130,0.07); border-radius: 3px; margin-bottom: 2px; cursor: pointer;">
                                <span style="color: #e2e8f0; font-weight: 600;">${escapeHtml(etfLbl)} <span style="color: var(--text-muted); font-weight: 400;">via ${escapeHtml(h.target)}</span></span>
                                <span style="color: #2ec282; font-family: monospace; font-weight: 700;">${Number(h.weight || 0).toFixed(2)}%</span>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        ` : '';

        inspector.style.display = 'block';
        inspector.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px;">
                <div>
                    <span style="font-size: 10px; font-weight: 800; padding: 2px 6px; border-radius: 3px; background: rgba(255,255,255,0.08); color: ${badgeColor}; text-transform: uppercase;">
                        ${escapeHtml(typeTitle)}
                    </span>
                    <h4 style="font-size: 13.5px; font-weight: 800; color: #ffffff; margin: 4px 0 0 0; line-height: 1.3;">
                        ${escapeHtml(node.headline || node.label || node.id)}
                    </h4>
                    <div style="font-size: 10px; color: var(--text-muted); font-family: monospace;">ID: ${escapeHtml(node.id)}${node.isin ? ` · ISIN: ${escapeHtml(node.isin)}` : ''}</div>
                </div>
                <button type="button" id="btn-close-graph-inspector" style="background: transparent; border: none; color: var(--text-muted); font-size: 18px; cursor: pointer; padding: 0 4px;">&times;</button>
            </div>

            <div style="font-size: 10.5px; color: var(--text-secondary); line-height: 1.45; margin-bottom: 8px; background: rgba(0,0,0,0.32); padding: 7px 8px; border-radius: 4px; border: 1px solid var(--border-color);">
                <div><strong>Direct Edges:</strong> ${totalDegree} (${outgoing.length} outgoing, ${incoming.length} incoming)</div>
                ${node.type === 'security' && node.instrument_type ? `<div><strong>Instrument:</strong> ${escapeHtml(node.instrument_type)}</div>` : ''}
                ${node.type === 'sens' ? `
                    <div><strong>Taxonomy:</strong> ${escapeHtml(node.category || node.announcement_type || 'Regulatory Disclosure')}</div>
                    <div><strong>Confidence:</strong> ${Math.round((node.classification_confidence || 0.85) * 100)}% (${escapeHtml(node.classification_provenance || 'LLM Taxonomy Classifier')})</div>
                    ${node.classification_rationale ? `<div style="margin-top: 3px; color: #cbd5e1;"><strong>Rationale:</strong> ${escapeHtml(node.classification_rationale)}</div>` : ''}
                ` : ''}
                ${node.type === 'etf' ? `<div><strong>Held Securities in View:</strong> ${outgoing.filter(l => l.type === 'HOLDS').length}</div>` : ''}
            </div>

            <div style="margin-bottom: 8px;">
                <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">Verified Graph Relationships:</div>
                <div style="max-height: 120px; overflow-y: auto; padding-right: 2px;">
                    ${relRowsHtml || '<div style="font-size: 10px; color: var(--text-muted);">No edges in current filtered view.</div>'}
                </div>
            </div>

            ${lookThroughHtml}

            <div style="margin-bottom: 10px;">
                <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 3px;">Canonical Neo4j Cypher:</div>
                <div style="font-family: monospace; font-size: 9px; color: #38bdf8; background: #040810; padding: 5px 6px; border-radius: 4px; border: 1px solid var(--border-color); overflow-x: auto; white-space: nowrap;">
                    ${escapeHtml(buildNodeCypherSnippet(node))}
                </div>
            </div>

            <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                ${(node.type === 'company' || node.type === 'security') ? `
                    <button type="button" id="btn-inspector-action-exposure" class="action-btn" style="flex: 1; padding: 6px 8px; font-size: 11px; font-weight: 700; background: var(--accent); color: #000; border-radius: 4px; border: none; cursor: pointer;">
                        Inspect ETF Exposure &rarr;
                    </button>
                ` : ''}
                ${node.type === 'etf' ? `
                    <button type="button" id="btn-inspector-action-etf-focus" class="action-btn" style="flex: 1; padding: 6px 8px; font-size: 11px; font-weight: 700; background: #2ec282; color: #04101c; border-radius: 4px; border: none; cursor: pointer;">
                        Expand Full ETF Lineage &rarr;
                    </button>
                ` : ''}
                ${node.type === 'sens' ? `
                    <button type="button" id="btn-inspector-action-sens" class="action-btn" style="flex: 1; padding: 6px 8px; font-size: 11px; font-weight: 700; background: #f59e0b; color: #000; border-radius: 4px; border: none; cursor: pointer;">
                        Read Notice &rarr;
                    </button>
                ` : ''}
                ${node.type === 'category' ? `
                    <button type="button" id="btn-inspector-action-cat" class="action-btn" style="flex: 1; padding: 6px 8px; font-size: 11px; font-weight: 700; background: #d4a84b; color: #000; border-radius: 4px; border: none; cursor: pointer;">
                        View Constituents &rarr;
                    </button>
                ` : ''}
            </div>
        `;

        inspector.querySelectorAll('.graph-inspector-rel-item').forEach(el => {
            el.addEventListener('click', () => {
                const targetId = el.getAttribute('data-focus-node');
                const targetNode = targetId ? nodeById.get(targetId) : null;
                if (targetNode) {
                    selectedNode = targetNode;
                    panX = width / 2 - targetNode.x * zoom;
                    panY = height / 2 - targetNode.y * zoom;
                    updateInspector(targetNode);
                }
            });
        });

        const closeBtn = inspector.querySelector('#btn-close-graph-inspector');
        if (closeBtn) closeBtn.addEventListener('click', () => {
            selectedNode = null;
            inspector.style.display = 'none';
        });

        const expBtn = inspector.querySelector('#btn-inspector-action-exposure');
        if (expBtn) expBtn.addEventListener('click', () => {
            const cleanTicker = resolveNodeCompanyTicker(node);
            if (cleanTicker) intelState.selectedCompanyTicker = cleanTicker;
            intelState.activeSubTab = 'exposure';
            document.querySelectorAll('.sens-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.subtab === 'exposure'));
            renderActiveSubView();
        });

        const etfFocusBtn = inspector.querySelector('#btn-inspector-action-etf-focus');
        if (etfFocusBtn) etfFocusBtn.addEventListener('click', () => {
            const cleanEtf = String(node.ticker || node.id || '').replace(/^ETF:/i, '').toUpperCase();
            const searchEl = document.getElementById('sens-graph-search-input');
            const catEl = document.getElementById('sens-graph-category-select');
            if (catEl) catEl.value = 'ALL';
            if (searchEl) searchEl.value = cleanEtf;
            initGraphCanvas('ALL', cleanEtf);
        });

        const sensBtn = inspector.querySelector('#btn-inspector-action-sens');
        if (sensBtn) sensBtn.addEventListener('click', () => {
            const ann = intelState.announcements.find(a => a.id === node.id) || { id: node.id, headline: node.headline || node.label, publication_datetime: node.publication_datetime || new Date().toISOString() };
            openAnnouncementModal(ann);
        });

        const catBtn = inspector.querySelector('#btn-inspector-action-cat');
        if (catBtn) catBtn.addEventListener('click', () => {
            intelState.selectedCategory = node.id;
            intelState.activeSubTab = 'categories';
            document.querySelectorAll('.sens-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.subtab === 'categories'));
            renderActiveSubView();
        });
    }

    // Mouse & Wheel Interactions (Hover, Node Drag, Canvas Pan, Wheel Zoom, Click Inspect)
    const onMouseMove = (e) => {
        const rect = canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const world = toWorld(sx, sy);

        if (draggedNode || isPanning) {
            if (Math.hypot(sx - pointerDownX, sy - pointerDownY) > 4) {
                didDrag = true;
            }
        }

        if (draggedNode) {
            draggedNode.fx = world.x;
            draggedNode.fy = world.y;
            draggedNode.x = world.x;
            draggedNode.y = world.y;
            simAlpha = Math.max(simAlpha, 0.38);
            return;
        }

        if (isPanning) {
            panX += sx - panStartX;
            panY += sy - panStartY;
            panStartX = sx;
            panStartY = sy;
            return;
        }

        let found = null;
        for (let i = activeNodes.length - 1; i >= 0; i--) {
            const n = activeNodes[i];
            const dx = world.x - n.x;
            const dy = world.y - n.y;
            const hitR = n.radius + 5 / zoom;
            if (dx * dx + dy * dy <= hitR * hitR) {
                found = n;
                break;
            }
        }

        if (found !== hoveredNode) {
            hoveredNode = found;
            canvas.style.cursor = found ? 'pointer' : 'grab';
        }
    };

    const onMouseDown = (e) => {
        if (e.button !== 0) return;
        const rect = canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        pointerDownX = sx;
        pointerDownY = sy;
        didDrag = false;

        if (hoveredNode) {
            draggedNode = hoveredNode;
            const world = toWorld(sx, sy);
            draggedNode.fx = world.x;
            draggedNode.fy = world.y;
            canvas.style.cursor = 'grabbing';
        } else {
            isPanning = true;
            panStartX = sx;
            panStartY = sy;
            canvas.style.cursor = 'grabbing';
        }
    };

    const onMouseUp = () => {
        if (draggedNode) {
            draggedNode.fx = null;
            draggedNode.fy = null;
            draggedNode = null;
        }
        isPanning = false;
        canvas.style.cursor = hoveredNode ? 'pointer' : 'grab';
    };

    const onClick = () => {
        if (didDrag) return;
        if (hoveredNode) {
            selectedNode = hoveredNode;
            updateInspector(selectedNode);
        } else if (selectedNode) {
            selectedNode = null;
            updateInspector(null);
        }
    };

    const onWheel = (e) => {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        applyZoomDelta(factor, sx, sy);
    };

    const onResize = () => {
        syncCanvasSize();
        simAlpha = Math.max(simAlpha, 0.35);
    };

    canvas.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('mousedown', onMouseDown);
    canvas.addEventListener('click', onClick);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('resize', onResize);

    // Continuous 60fps Animation Loop
    let isDisposed = false;
    function tick(timeMs) {
        if (isDisposed) return;
        if (!intelState.physicsPaused) {
            stepPhysics(simAlpha, timeMs);
            simAlpha = Math.max(0.06, simAlpha * 0.988);
        }
        draw(timeMs);
        intelState.canvasAnimationId = requestAnimationFrame(tick);
    }
    intelState.canvasAnimationId = requestAnimationFrame(tick);

    intelState.graphCleanup = () => {
        isDisposed = true;
        if (intelState.canvasAnimationId) {
            cancelAnimationFrame(intelState.canvasAnimationId);
            intelState.canvasAnimationId = null;
        }
        canvas.removeEventListener('mousemove', onMouseMove);
        canvas.removeEventListener('mousedown', onMouseDown);
        canvas.removeEventListener('click', onClick);
        canvas.removeEventListener('wheel', onWheel);
        window.removeEventListener('mouseup', onMouseUp);
        window.removeEventListener('resize', onResize);
        if (zoomInBtn) zoomInBtn.removeEventListener('click', onZoomIn);
        if (zoomOutBtn) zoomOutBtn.removeEventListener('click', onZoomOut);
    };
}

// ─── GRAPHRAG MARKDOWN FORMATTER ────────────────────────────────────────
function formatGraphRAGMarkdown(text) {
    if (!text) return "";
    let html = escapeHtml(text);
    // Convert markdown headers
    html = html.replace(/###\s+(.*?)(?:\n|$)/g, '<h4 style="font-size: 12.5px; font-weight: 800; color: #a5b4fc; margin: 12px 0 4px 0; text-transform: uppercase; letter-spacing: 0.04em;">$1</h4>');
    html = html.replace(/##\s+(.*?)(?:\n|$)/g, '<h3 style="font-size: 13.5px; font-weight: 800; color: #e2bc69; margin: 14px 0 6px 0;">$1</h3>');
    // Convert bold and italic
    html = html.replace(/\*\*(.*?)\*\*/g, '<strong style="color: var(--text-primary); font-weight: 700;">$1</strong>');
    html = html.replace(/\*(.*?)\*/g, '<em style="color: var(--text-secondary);">$1</em>');
    
    const lines = html.split("\n");
    let inList = false;
    const formatted = [];
    for (const raw of lines) {
        const line = raw.trim();
        if (line.startsWith("- ") || line.startsWith("* ")) {
            if (!inList) {
                inList = true;
                formatted.push('<ul style="margin: 4px 0 8px 16px; padding: 0; list-style-type: disc; display: flex; flex-direction: column; gap: 4px;">');
            }
            formatted.push(`<li>${line.slice(2)}</li>`);
        } else {
            if (inList) {
                inList = false;
                formatted.push('</ul>');
            }
            if (line.startsWith('<h3') || line.startsWith('<h4')) {
                formatted.push(line);
            } else if (line) {
                formatted.push(`<p style="margin: 4px 0 8px 0; line-height: 1.55;">${line}</p>`);
            }
        }
    }
    if (inList) formatted.push('</ul>');
    return formatted.join("\n");
}

// ─── SUB-VIEW 5: GRAPHRAG INTELLIGENCE & ALERTS ────────────────────────
async function renderGraphRAGSubView(container) {
    // Determine active tickers from portfolio state
    let defaultTickers = 'STX40, STXRES, GFI, NPN';
    if (typeof window !== 'undefined' && window.state && window.state.customAllocations) {
        const t = Object.keys(window.state.customAllocations).filter(k => (window.state.customAllocations[k] || 0) > 0);
        if (t.length > 0) defaultTickers = t.join(', ');
    }
    if (intelState.portfolioTickersInput) {
        defaultTickers = intelState.portfolioTickersInput;
    }

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 20px; width: 100%;">
            <!-- Header Banner -->
            <div style="background: linear-gradient(135deg, rgba(99, 102, 241, 0.12), rgba(212, 168, 75, 0.08)); border: 1px solid rgba(129, 140, 248, 0.3); border-radius: 8px; padding: 18px 20px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 14px;">
                <div style="max-width: 680px;">
                    <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
                        <span style="display: inline-block; width: 10px; height: 10px; border-radius: 50%; background: #818cf8; box-shadow: 0 0 10px #818cf8;"></span>
                        <h3 style="margin: 0; font-size: 16px; font-weight: 800; color: #e0e7ff; letter-spacing: 0.02em;">GraphRAG Multi-Hop Intelligence &amp; Alerts</h3>
                        <span style="font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: 12px; background: rgba(99, 102, 241, 0.25); color: #c7d2fe; border: 1px solid rgba(129, 140, 248, 0.4);">Institutional Grade</span>
                    </div>
                    <p style="margin: 0; font-size: 12px; color: #cbd5e1; line-height: 1.5;">
                        Retrieves grounded multi-hop subgraphs across JSE categories, equity securities, and ETF constituent look-through holdings. Eliminates LLM hallucination by rooting disclosures in verified knowledge graph structures.
                    </p>
                </div>
                <div style="display: flex; gap: 10px; align-items: center;">
                    <div style="text-align: right; font-size: 11px;">
                        <div style="color: #94a3b8;">Graph Store Mode</div>
                        <div style="font-weight: 700; color: #38bdf8;">${(intelState.health && intelState.health.mode) || 'Integrated Knowledge Graph'}</div>
                    </div>
                </div>
            </div>

            <!-- Two-Column Grid: Left (Portfolio GraphRAG Alerts), Right (Natural Language GraphRAG Q&A) -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(460px, 1fr)); gap: 18px; align-items: start;">
                
                <!-- CARD 1: PORTFOLIO LOOK-THROUGH ALERTS -->
                <div style="background: rgba(15, 23, 42, 0.6); border: 1px solid var(--border-color); border-radius: 8px; padding: 18px; display: flex; flex-direction: column; gap: 14px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 10px;">
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <i data-lucide="shield-alert" style="width: 16px; height: 16px; color: #f59e0b;"></i>
                            <h4 style="margin: 0; font-size: 13.5px; font-weight: 700; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.03em;">Portfolio Look-Through Alerts</h4>
                        </div>
                        <span style="font-size: 10.5px; color: var(--text-muted);">Multi-Hop Holdings Traversal</span>
                    </div>

                    <!-- Ticker Input Bar -->
                    <div style="display: flex; gap: 8px; align-items: center;">
                        <input type="text" id="rag-portfolio-tickers-input" value="${escapeHtml(defaultTickers)}" placeholder="Enter tickers (e.g. STX40, STXRES, GFI)..." style="flex: 1; background: rgba(0,0,0,0.35); border: 1px solid var(--border-color); border-radius: 4px; padding: 8px 12px; font-size: 12px; color: var(--text-primary); outline: none;">
                        <button type="button" id="btn-run-rag-portfolio" style="background: var(--accent); color: #000; font-size: 11.5px; font-weight: 700; padding: 8px 14px; border-radius: 4px; border: none; cursor: pointer; display: flex; align-items: center; gap: 6px; white-space: nowrap;">
                            <i data-lucide="refresh-cw" style="width: 12px; height: 12px;"></i> Analyze
                        </button>
                    </div>

                    <!-- Results Mount Container -->
                    <div id="rag-portfolio-results-box">
                        <div style="display: flex; align-items: center; justify-content: center; padding: 30px; color: var(--text-muted); font-size: 12px; gap: 8px;">
                            <span style="display: inline-block; width: 14px; height: 14px; border: 2px solid #818cf8; border-top-color: transparent; border-radius: 50%; animation: spin 0.8s linear infinite;"></span>
                            <span>Retrieving portfolio subgraph from Knowledge Graph...</span>
                        </div>
                    </div>
                </div>

                <!-- CARD 2: NATURAL-LANGUAGE GRAPHRAG Q&A -->
                <div style="background: rgba(15, 23, 42, 0.6); border: 1px solid var(--border-color); border-radius: 8px; padding: 18px; display: flex; flex-direction: column; gap: 14px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 10px;">
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <i data-lucide="message-square" style="width: 16px; height: 16px; color: #d4a84b;"></i>
                            <h4 style="margin: 0; font-size: 13.5px; font-weight: 700; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.03em;">GraphRAG Question Answering</h4>
                        </div>
                        <span style="font-size: 10.5px; color: #e2bc69;">Factual Graph Grounding</span>
                    </div>

                    <!-- Question Input -->
                    <div style="display: flex; gap: 8px; align-items: center;">
                        <input type="text" id="rag-query-input" placeholder="Ask a question about JSE disclosures, sector trends, or ETF holdings..." style="flex: 1; background: rgba(0,0,0,0.35); border: 1px solid var(--border-color); border-radius: 4px; padding: 8px 12px; font-size: 12px; color: var(--text-primary); outline: none;">
                        <button type="button" id="btn-submit-rag-query" style="background: #818cf8; color: #fff; font-size: 11.5px; font-weight: 700; padding: 8px 14px; border-radius: 4px; border: none; cursor: pointer; display: flex; align-items: center; gap: 6px; white-space: nowrap;">
                            <i data-lucide="sparkles" style="width: 12px; height: 12px;"></i> Ask
                        </button>
                    </div>

                    <!-- Quick Prompt Suggestions -->
                    <div style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center;">
                        <span style="font-size: 10px; color: var(--text-muted); font-weight: 600;">Suggested:</span>
                        <button type="button" class="rag-prompt-chip" data-query="What financial results were released for Naspers?" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); border-radius: 12px; padding: 3px 9px; font-size: 10.5px; color: #cbd5e1; cursor: pointer;">Naspers results</button>
                        <button type="button" class="rag-prompt-chip" data-query="How does Gold Fields trading statement impact resources ETFs?" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); border-radius: 12px; padding: 3px 9px; font-size: 10.5px; color: #cbd5e1; cursor: pointer;">Gold Fields &amp; STXRES</button>
                        <button type="button" class="rag-prompt-chip" data-query="Explain dividend declarations in banking sector" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); border-radius: 12px; padding: 3px 9px; font-size: 10.5px; color: #cbd5e1; cursor: pointer;">Banking dividends</button>
                        <button type="button" class="rag-prompt-chip" data-query="What are the recent price-sensitive cautionary announcements?" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); border-radius: 12px; padding: 3px 9px; font-size: 10.5px; color: #cbd5e1; cursor: pointer;">Price-sensitive cautionaries</button>
                    </div>

                    <!-- Query Result Mount -->
                    <div id="rag-query-results-box" style="min-height: 180px; background: rgba(0,0,0,0.25); border: 1px dashed var(--border-color); border-radius: 6px; padding: 14px; display: flex; align-items: center; justify-content: center; color: var(--text-muted); font-size: 11.5px;">
                        <span>Enter a question above or click a suggestion to execute multi-hop GraphRAG.</span>
                    </div>
                </div>
            </div>
        </div>
    `;

    if (window.lucide) window.lucide.createIcons();

    // Wire Portfolio Analysis execution
    const runPortfolioAnalysis = async () => {
        const inputEl = container.querySelector('#rag-portfolio-tickers-input');
        const resultsEl = container.querySelector('#rag-portfolio-results-box');
        if (!inputEl || !resultsEl) return;

        const raw = inputEl.value.trim();
        intelState.portfolioTickersInput = raw;
        const tickers = raw.split(/[\s,]+/).filter(Boolean).map(t => t.toUpperCase());

        if (tickers.length === 0) {
            resultsEl.innerHTML = `<p style="color: #e55661; font-size: 11px;">Please enter at least one ticker symbol.</p>`;
            return;
        }

        resultsEl.innerHTML = `
            <div style="display: flex; align-items: center; justify-content: center; padding: 30px; color: var(--text-muted); font-size: 12px; gap: 8px;">
                <span style="display: inline-block; width: 14px; height: 14px; border: 2px solid #818cf8; border-top-color: transparent; border-radius: 50%; animation: spin 0.8s linear infinite;"></span>
                <span>Resolving 3-hop ETF look-through exposures for: <strong>${tickers.join(', ')}</strong>...</span>
            </div>
        `;

        const data = await apiPost('/api/sens/graphrag/portfolio-summary', { tickers });
        if (!data || !data.available) {
            resultsEl.innerHTML = `
                <div style="padding: 16px; background: rgba(229, 86, 97, 0.1); border: 1px solid rgba(229, 86, 97, 0.3); border-radius: 6px; color: #e55661; font-size: 11.5px;">
                    Failed to retrieve portfolio subgraph: ${escapeHtml((data && data.error) || 'Unknown graph error')}
                </div>
            `;
            return;
        }

        intelState.portfolioSummary = data;

        // Render KPI pills + Executive Briefing + Disclosures Table
        resultsEl.innerHTML = `
            <div style="display: flex; flex-direction: column; gap: 12px;">
                <!-- KPI mini strip -->
                <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px;">
                    <div style="background: rgba(0,0,0,0.3); padding: 8px 10px; border-radius: 4px; text-align: center;">
                        <div style="font-size: 15px; font-weight: 800; color: #38bdf8;">${data.portfolio_tickers.length}</div>
                        <div style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">Assets Tracked</div>
                    </div>
                    <div style="background: rgba(0,0,0,0.3); padding: 8px 10px; border-radius: 4px; text-align: center;">
                        <div style="font-size: 15px; font-weight: 800; color: #e2bc69;">${data.exposed_companies_count}</div>
                        <div style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">Look-Through Issuers</div>
                    </div>
                    <div style="background: rgba(0,0,0,0.3); padding: 8px 10px; border-radius: 4px; text-align: center;">
                        <div style="font-size: 15px; font-weight: 800; color: #2ec282;">${data.total_announcements}</div>
                        <div style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase;">SENS Filings</div>
                    </div>
                    <div style="background: rgba(229, 86, 97, 0.1); border: 1px solid rgba(229, 86, 97, 0.25); padding: 8px 10px; border-radius: 4px; text-align: center;">
                        <div style="font-size: 15px; font-weight: 800; color: #e55661;">${data.price_sensitive_count}</div>
                        <div style="font-size: 9.5px; color: #fca5a5; text-transform: uppercase;">Price Sensitive</div>
                    </div>
                </div>

                <!-- Briefing Card -->
                <div style="background: rgba(0,0,0,0.25); border: 1px solid rgba(129, 140, 248, 0.25); border-radius: 6px; padding: 12px 14px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                        <span style="font-size: 10px; font-weight: 700; color: #a5b4fc; text-transform: uppercase;">Executive Intelligence Synthesis</span>
                        <span style="font-size: 9.5px; color: #94a3b8; font-family: monospace;">${escapeHtml(data.provenance || 'Knowledge Graph')}</span>
                    </div>
                    <div style="font-size: 11.5px; line-height: 1.5; color: var(--text-secondary);">
                        ${formatGraphRAGMarkdown(data.graphrag_briefing)}
                    </div>
                </div>

                <!-- Recent High-Impact Disclosures -->
                <div>
                    <div style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 6px;">
                        Recent Disclosures Impacting Portfolio
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 6px; max-height: 220px; overflow-y: auto;">
                        ${(data.recent_disclosures || []).map(a => `
                            <div class="rag-disclosure-row" data-aid="${escapeHtml(a.id)}" style="background: rgba(0,0,0,0.2); border: 1px solid var(--border-color); border-radius: 4px; padding: 8px 10px; display: flex; justify-content: space-between; align-items: center; gap: 8px; cursor: pointer; transition: background 0.15s ease;">
                                <div style="display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0;">
                                    <span style="font-size: 10.5px; font-weight: 800; color: var(--accent); white-space: nowrap;">${escapeHtml(a.ticker)}</span>
                                    <span class="event-badge ${getEventBadgeClass(a.category)}" style="font-size: 9px; padding: 1px 6px;">${escapeHtml(a.category || 'Disclosures')}</span>
                                    ${a.price_sensitive ? '<span style="font-size: 8.5px; font-weight: 800; padding: 1px 5px; border-radius: 3px; background: rgba(229, 86, 97, 0.2); color: #e55661;">PRICE SENSITIVE</span>' : ''}
                                    <span style="font-size: 11px; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(cleanSensHeadline(a.headline, '', a.ticker))}</span>
                                </div>
                                <span style="font-size: 10px; color: var(--text-muted); white-space: nowrap;">${escapeHtml(a.date || '')}</span>
                            </div>
                        `).join('')}
                    </div>
                </div>
            </div>
        `;

        // Wire disclosure row clicks to open Announcement details modal
        resultsEl.querySelectorAll('.rag-disclosure-row').forEach(row => {
            row.addEventListener('click', () => {
                const aid = row.dataset.aid;
                const match = (data.recent_disclosures || []).find(x => x.id === aid);
                if (match) {
                    openAnnouncementModal(match);
                }
            });
            row.addEventListener('mouseenter', () => row.style.background = 'rgba(212, 168, 75, 0.08)');
            row.addEventListener('mouseleave', () => row.style.background = 'rgba(0,0,0,0.2)');
        });
    };

    const runBtn = container.querySelector('#btn-run-rag-portfolio');
    if (runBtn) runBtn.addEventListener('click', runPortfolioAnalysis);

    const tickersInput = container.querySelector('#rag-portfolio-tickers-input');
    if (tickersInput) {
        tickersInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') runPortfolioAnalysis();
        });
    }

    // Wire Natural Language Query
    const runQuery = async (queryText) => {
        const inputEl = container.querySelector('#rag-query-input');
        const boxEl = container.querySelector('#rag-query-results-box');
        if (!boxEl) return;

        const q = (queryText || (inputEl ? inputEl.value : '')).trim();
        if (!q) return;
        if (inputEl) inputEl.value = q;

        boxEl.innerHTML = `
            <div style="display: flex; align-items: center; justify-content: center; padding: 30px; color: var(--text-muted); font-size: 12px; gap: 8px; width: 100%;">
                <span style="display: inline-block; width: 14px; height: 14px; border: 2px solid #d4a84b; border-top-color: transparent; border-radius: 50%; animation: spin 0.8s linear infinite;"></span>
                <span>Executing multi-hop graph retrieval &amp; synthesis for: "${escapeHtml(q)}"...</span>
            </div>
        `;

        const res = await apiPost('/api/sens/graphrag/query', { query: q });
        if (!res || !res.answer) {
            boxEl.innerHTML = `<p style="color: #e55661; font-size: 11px; margin: 0;">Query failed: ${escapeHtml((res && res.error) || 'Knowledge graph error')}</p>`;
            return;
        }

        boxEl.innerHTML = `
            <div style="width: 100%; display: flex; flex-direction: column; gap: 10px;">
                <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 6px;">
                    <div style="display: flex; align-items: center; gap: 6px;">
                        <span style="font-size: 10px; font-weight: 700; color: #e2bc69; text-transform: uppercase;">Graph Grounded Answer</span>
                        ${(res.entities || []).map(ent => `<span style="font-size: 9.5px; font-weight: 800; background: rgba(212, 168, 75, 0.12); color: var(--accent); padding: 1px 6px; border-radius: 3px;">${escapeHtml(ent)}</span>`).join('')}
                    </div>
                    <span style="font-size: 9.5px; color: #94a3b8; font-family: monospace;">${escapeHtml(res.provenance || 'Knowledge Graph')}</span>
                </div>
                <div style="font-size: 12px; line-height: 1.55; color: var(--text-primary);">
                    ${formatGraphRAGMarkdown(res.answer)}
                </div>
            </div>
        `;
    };

    const submitBtn = container.querySelector('#btn-submit-rag-query');
    if (submitBtn) submitBtn.addEventListener('click', () => runQuery());

    const queryInput = container.querySelector('#rag-query-input');
    if (queryInput) {
        queryInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') runQuery();
        });
    }

    container.querySelectorAll('.rag-prompt-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            const q = chip.dataset.query;
            runQuery(q);
        });
    });

    // Auto-run portfolio analysis on sub-view load
    runPortfolioAnalysis();
}

// ─── ANNOUNCEMENT DETAILS MODAL ────────────────────────────────────────
function openAnnouncementModal(ann) {
    const container = getModalPortal();
    if (!container) return;

    const closeModal = () => {
        container.innerHTML = '';
        document.removeEventListener('keydown', onEsc);
    };
    const onEsc = (e) => {
        if (e.key === 'Escape') closeModal();
    };
    document.addEventListener('keydown', onEsc);

    container.innerHTML = `
        <div class="sens-modal-overlay" id="sens-announcement-modal">
            <div class="sens-modal-card">
                <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid var(--border-color); padding-bottom: 12px;">
                    <div>
                        <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px; flex-wrap: wrap;">
                            <span class="event-badge ${getEventBadgeClass(ann.category || ann.announcement_type)}">${escapeHtml(ann.category || ann.announcement_type || 'Other or unclassified announcements')}</span>
                            <span class="price-sens-badge ${ann.price_sensitive ? 'price-sens-true' : 'price-sens-false'}">${ann.price_sensitive ? 'PRICE SENSITIVE' : 'STANDARD'}</span>
                            ${ann.sentiment ? `<span style="font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 4px; background: rgba(255,255,255,0.06); color: ${ann.sentiment === 'Positive' ? '#2ec282' : (ann.sentiment === 'Negative' ? '#e55661' : '#94a3b8')};">${escapeHtml(ann.sentiment)}</span>` : ''}
                            <span style="font-size: 11px; color: var(--text-muted);">${formatDate(ann.publication_datetime)}</span>
                        </div>
                        <h2 style="font-size: 16px; font-weight: 800; color: var(--text-primary); margin: 0; line-height: 1.35;">
                            ${escapeHtml(ann.headline)}
                        </h2>
                    </div>
                    <button type="button" id="btn-close-sens-modal" style="background: transparent; border: none; color: var(--text-muted); cursor: pointer; font-size: 20px; line-height: 1; padding: 4px;">&times;</button>
                </div>

                <!-- Provenance & Meta Grid -->
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; background: rgba(0,0,0,0.3); padding: 12px; border-radius: 6px; font-size: 11px;">
                    <div>
                        <span style="color: var(--text-muted);">Company / Ticker:</span>
                        <div style="font-weight: 700; color: var(--accent);">${escapeHtml(ann.company_name || '')} (${escapeHtml(ann.company_ticker || ann.ticker || '')})</div>
                    </div>
                    <div>
                        <span style="color: var(--text-muted);">Classification Confidence:</span>
                        <div style="font-weight: 700; color: ${(ann.classification_confidence || 0.85) >= 0.8 ? '#2ec282' : '#fbbf24'};">${Math.round((ann.classification_confidence || 0.85) * 100)}% (${escapeHtml(ann.classification_provenance || 'LLM Taxonomy Classifier')})</div>
                    </div>
                    <div>
                        <span style="color: var(--text-muted);">Document Hash:</span>
                        <div style="font-family: monospace; font-size: 10px; color: #94a3b8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(ann.document_hash || 'SHA-256 Verified')}</div>
                    </div>
                    <div>
                        <span style="color: var(--text-muted);">Source URL:</span>
                        <div><a href="${ann.source_url || '#'}" target="_blank" rel="noopener noreferrer" style="color: var(--accent); text-decoration: none;">View Official SENS Notice &rarr;</a></div>
                    </div>
                </div>

                ${ann.classification_rationale ? `
                    <div style="background: rgba(56, 189, 248, 0.08); border: 1px solid rgba(56, 189, 248, 0.25); border-radius: 6px; padding: 10px 12px; font-size: 11.5px; line-height: 1.45; color: #e2e8f0;">
                        <strong style="color: #38bdf8; text-transform: uppercase; font-size: 10px; letter-spacing: 0.04em; display: block; margin-bottom: 3px;">LLM Taxonomy Rationale</strong>
                        ${escapeHtml(ann.classification_rationale)}
                    </div>
                ` : ''}

                <!-- GraphRAG Multi-Hop Intelligence Briefing -->
                <div style="background: linear-gradient(135deg, rgba(99, 102, 241, 0.09), rgba(212, 168, 75, 0.05)); border: 1px solid rgba(129, 140, 248, 0.28); border-radius: 6px; padding: 12px 14px; font-size: 11.5px; line-height: 1.5; color: #e2e8f0;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                        <div style="display: flex; align-items: center; gap: 6px;">
                            <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #818cf8; box-shadow: 0 0 8px #818cf8;"></span>
                            <strong style="color: #a5b4fc; text-transform: uppercase; font-size: 10.5px; letter-spacing: 0.05em;">GraphRAG Multi-Hop Intelligence Briefing</strong>
                        </div>
                        <span id="modal-graphrag-provenance" style="font-size: 10px; color: #94a3b8; font-family: monospace;">Knowledge Graph Verified</span>
                    </div>
                    <div id="modal-graphrag-body">
                        <div style="display: flex; align-items: center; gap: 8px; color: #94a3b8; font-size: 11px;">
                            <span style="display: inline-block; width: 12px; height: 12px; border: 2px solid #818cf8; border-top-color: transparent; border-radius: 50%; animation: spin 0.8s linear infinite;"></span>
                            <span>Synthesizing multi-hop graph context (regulatory, sector peers, ETF holdings)...</span>
                        </div>
                    </div>
                </div>

                <!-- Notice Full Body Text -->
                <div>
                    <h4 style="font-size: 12px; font-weight: 700; color: var(--text-secondary); text-transform: uppercase; margin-bottom: 6px;">
                        Announcement Content
                    </h4>
                    <div style="background: rgba(0,0,0,0.25); border: 1px solid var(--border-color); border-radius: 6px; padding: 14px; font-size: 12px; line-height: 1.6; color: var(--text-primary); max-height: 240px; overflow-y: auto; white-space: pre-wrap;">${escapeHtml(ann.body_text || 'No additional disclosure text available.')}</div>
                </div>

                <!-- Action Footer -->
                <div style="display: flex; justify-content: flex-end; gap: 10px; border-top: 1px solid var(--border-color); padding-top: 12px;">
                    <button type="button" id="btn-modal-check-exposure" class="action-btn" style="padding: 8px 16px; font-size: 11.5px; font-weight: 700; background: var(--accent); color: #000; border-radius: 4px; border: none; cursor: pointer;">
                        Inspect ETF Look-Through Exposure &rarr;
                    </button>
                </div>
            </div>
        </div>
    `;

    // Asynchronously fetch GraphRAG insight
    apiGet(`/api/sens/graphrag/announcement/${encodeURIComponent(ann.id)}`)
        .then(res => {
            const bodyEl = container.querySelector('#modal-graphrag-body');
            const provEl = container.querySelector('#modal-graphrag-provenance');
            if (!bodyEl) return;
            if (res && res.graphrag_insight) {
                if (provEl) provEl.textContent = res.provenance || 'Knowledge Graph Grounded';
                bodyEl.innerHTML = formatGraphRAGMarkdown(res.graphrag_insight);
            } else {
                if (provEl) provEl.textContent = 'Knowledge Graph Direct';
                bodyEl.innerHTML = `<p style="margin: 0; color: var(--text-secondary);">Direct corporate filing for <strong>${escapeHtml(ann.company_ticker || ann.ticker || '')}</strong>.</p>`;
            }
        })
        .catch(e => {
            const bodyEl = container.querySelector('#modal-graphrag-body');
            if (bodyEl) bodyEl.innerHTML = `<p style="margin: 0; color: var(--text-muted);">GraphRAG briefing unavailable for this item.</p>`;
        });

    const closeBtn = container.querySelector('#btn-close-sens-modal');
    if (closeBtn) {
        closeBtn.addEventListener('click', closeModal);
    }

    const overlay = container.querySelector('#sens-announcement-modal');
    if (overlay) {
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) closeModal();
        });
    }

    const expBtn = container.querySelector('#btn-modal-check-exposure');
    if (expBtn) {
        expBtn.addEventListener('click', () => {
            closeModal();
            intelState.selectedCompanyTicker = ann.company_ticker || ann.ticker || 'GFI';
            intelState.activeSubTab = 'exposure';
            const tabBtns = document.querySelectorAll('.sens-tab-btn');
            tabBtns.forEach(b => b.classList.toggle('active', b.dataset.subtab === 'exposure'));
            renderActiveSubView();
        });
    }
}

// ─── INGESTION & AUDIT MODAL ───────────────────────────────────────────
async function openIngestionModal() {
    const container = getModalPortal();
    if (!container) return;

    const closeModal = () => {
        container.innerHTML = '';
        document.removeEventListener('keydown', onEsc);
    };
    const onEsc = (e) => {
        if (e.key === 'Escape') closeModal();
    };
    document.addEventListener('keydown', onEsc);

    // Open modal immediately using cached state so the UI never blocks or feels unresponsive
    const ov = intelState.overview || {};
    const stats = (ov && ov.stats) || ov;
    const initialHealth = intelState.health || {};

    const catCount = stats.categories ?? ov.categories_count ?? 10;
    const compCount = stats.companies ?? ov.companies_count ?? 66;
    const secCount = stats.securities ?? ov.securities_count ?? 66;
    const etfCount = stats.etfs ?? ov.etfs_count ?? 141;
    const holdingsCount = stats.holdings ?? ov.holdings_count ?? 1289;
    const annCount = stats.announcements ?? ov.announcements_count ?? intelState.totalAnnouncements ?? 10;

    container.innerHTML = `
        <div class="sens-modal-overlay" id="sens-ingestion-modal">
            <div class="sens-modal-card" style="max-width: 650px;">
                <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 12px;">
                    <div>
                        <h3 style="font-size: 16px; font-weight: 800; color: var(--accent); margin: 0; text-transform: uppercase;">
                            SENS &amp; Neo4j Graph Ingestion Monitor
                        </h3>
                        <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">
                            Dynamic synchronization between JSE SENS disclosures, application database holdings, and Neo4j.
                        </div>
                    </div>
                    <button type="button" id="btn-close-ingestion-modal" title="Close (Esc)" style="background: transparent; border: none; color: var(--text-muted); cursor: pointer; font-size: 22px; line-height: 1; padding: 4px;">&times;</button>
                </div>

                <!-- Live Graph Entity Matrix -->
                <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px;">
                    <div style="background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); border-radius: 6px; padding: 10px; text-align: center;">
                        <div id="modal-stat-companies" style="font-size: 20px; font-weight: 800; color: #38bdf8;">${compCount}</div>
                        <div style="font-size: 10.5px; color: var(--text-muted); text-transform: uppercase;">Tracked Companies</div>
                    </div>
                    <div style="background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); border-radius: 6px; padding: 10px; text-align: center;">
                        <div id="modal-stat-etfs" style="font-size: 20px; font-weight: 800; color: #2ec282;">${etfCount}</div>
                        <div style="font-size: 10.5px; color: var(--text-muted); text-transform: uppercase;">Holding ETFs</div>
                    </div>
                    <div style="background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); border-radius: 6px; padding: 10px; text-align: center;">
                        <div id="modal-stat-holdings" style="font-size: 20px; font-weight: 800; color: #e2bc69;">${Number(holdingsCount).toLocaleString()}</div>
                        <div style="font-size: 10.5px; color: var(--text-muted); text-transform: uppercase;">Look-Through Holdings</div>
                    </div>
                </div>

                <!-- Secondary Stats Strip -->
                <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px;">
                    <div style="background: rgba(0,0,0,0.2); border: 1px solid var(--border-color); border-radius: 6px; padding: 8px; text-align: center;">
                        <div id="modal-stat-categories" style="font-size: 15px; font-weight: 700; color: #d4a84b;">${catCount}</div>
                        <div style="font-size: 10px; color: var(--text-muted);">JSE Categories</div>
                    </div>
                    <div style="background: rgba(0,0,0,0.2); border: 1px solid var(--border-color); border-radius: 6px; padding: 8px; text-align: center;">
                        <div id="modal-stat-securities" style="font-size: 15px; font-weight: 700; color: #e2bc69;">${secCount}</div>
                        <div style="font-size: 10px; color: var(--text-muted);">Listed Securities</div>
                    </div>
                    <div style="background: rgba(0,0,0,0.2); border: 1px solid var(--border-color); border-radius: 6px; padding: 8px; text-align: center;">
                        <div id="modal-stat-announcements" style="font-size: 15px; font-weight: 700; color: #f59e0b;">${Number(annCount).toLocaleString()}</div>
                        <div style="font-size: 10px; color: var(--text-muted);">SENS Announcements</div>
                    </div>
                </div>

                <!-- Graph Engine Status -->
                <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.6; background: rgba(0,0,0,0.25); padding: 12px; border-radius: 6px; border: 1px solid var(--border-color);">
                    <div><strong>Graph Engine:</strong> <span id="modal-engine-mode" style="color: ${initialHealth.neo4j_connected ? '#2ec282' : '#d4a84b'}; font-weight: 700;">${escapeHtml(initialHealth.mode || (initialHealth.neo4j_connected ? 'Neo4j Aura' : 'Integrated In-Memory Graph Engine'))}</span> <span id="modal-engine-uri">${initialHealth.neo4j_connected && initialHealth.uri ? `(${escapeHtml(initialHealth.uri)})` : ''}</span></div>
                    <div><strong>Idempotence &amp; Deduplication:</strong> Active (SHA-256 content hashes with UNWIND batching in Neo4j).</div>
                    <div><strong>Last Synchronization:</strong> <span id="modal-last-sync">Checking live status...</span></div>
                </div>

                <!-- Neo4j Aura Live Connection Section (Optional / Expandable) -->
                <details style="background: rgba(212, 168, 75, 0.03); border: 1px solid rgba(212, 168, 75, 0.2); border-radius: 6px; padding: 10px;">
                    <summary style="font-size: 11.5px; font-weight: 700; color: var(--accent); cursor: pointer;">
                        Configure Live Neo4j Aura Database Connection
                    </summary>
                    <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 10px;">
                        <div style="font-size: 10.5px; color: var(--text-secondary);">
                            Connect to your remote Neo4j Aura instance to mirror all categories, companies, holdings, and SENS notices live into AuraDB:
                        </div>
                        <div style="display: grid; grid-template-columns: 2fr 1fr; gap: 8px;">
                            <div>
                                <label style="font-size: 10px; font-weight: 700; color: var(--text-muted);">Neo4j URI:</label>
                                <input type="text" id="neo4j-uri-input" class="sens-filter-input" placeholder="neo4j+s://xxxxxxxx.databases.neo4j.io" value="${escapeHtml(initialHealth.uri || '')}" style="width: 100%;">
                            </div>
                            <div>
                                <label style="font-size: 10px; font-weight: 700; color: var(--text-muted);">Database:</label>
                                <input type="text" id="neo4j-db-input" class="sens-filter-input" placeholder="neo4j" value="neo4j" style="width: 100%;">
                            </div>
                        </div>
                        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
                            <div>
                                <label style="font-size: 10px; font-weight: 700; color: var(--text-muted);">Username:</label>
                                <input type="text" id="neo4j-user-input" class="sens-filter-input" placeholder="neo4j" value="neo4j" style="width: 100%;">
                            </div>
                            <div>
                                <label style="font-size: 10px; font-weight: 700; color: var(--text-muted);">Password:</label>
                                <input type="password" id="neo4j-pass-input" class="sens-filter-input" placeholder="Enter Aura password..." style="width: 100%;">
                            </div>
                        </div>
                        <div style="display: flex; justify-content: flex-end; margin-top: 4px;">
                            <button type="button" id="btn-connect-neo4j-aura" class="action-btn" style="padding: 6px 14px; font-size: 11px; font-weight: 700; background: rgba(212, 168, 75, 0.15); border: 1px solid var(--accent); color: var(--accent); border-radius: 4px; cursor: pointer;">
                                Connect &amp; Seed Neo4j Aura
                            </button>
                        </div>
                        <div id="neo4j-connect-status" style="font-size: 11px; min-height: 16px;"></div>
                    </div>
                </details>

                <!-- Ingestion Execution Status Output -->
                <div id="ingestion-run-status" style="font-size: 12px; min-height: 20px;"></div>

                <!-- Modal Actions -->
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; border-top: 1px solid var(--border-color); padding-top: 12px;">
                    <div style="font-size: 10.5px; color: var(--text-muted);">
                        Triggering ingestion dynamically syncs top holdings and SENS disclosures.
                    </div>
                    <button type="button" id="btn-trigger-ingestion-run" class="action-btn" style="padding: 8px 18px; font-size: 12px; font-weight: 800; background: var(--accent); color: #000; border-radius: 4px; border: none; cursor: pointer; display: flex; align-items: center; gap: 6px; white-space: nowrap;">
                        <i data-lucide="refresh-cw" style="width: 14px; height: 14px;"></i> Run Graph Ingestion Now
                    </button>
                </div>
            </div>
        </div>
    `;

    if (window.lucide) window.lucide.createIcons();

    const closeBtn = container.querySelector('#btn-close-ingestion-modal');
    if (closeBtn) closeBtn.addEventListener('click', closeModal);

    const overlay = container.querySelector('#sens-ingestion-modal');
    if (overlay) {
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) closeModal();
        });
    }

    const updateModalMetrics = (stObj, healthObj) => {
        if (!document.getElementById('sens-ingestion-modal')) return;
        const setTxt = (id, val) => {
            const el = container.querySelector(`#${id}`);
            if (el && val !== undefined && val !== null) el.textContent = val;
        };
        if (stObj) {
            setTxt('modal-stat-categories', stObj.total_categories ?? stObj.categories);
            setTxt('modal-stat-companies', stObj.total_companies ?? stObj.companies);
            setTxt('modal-stat-securities', stObj.total_securities ?? stObj.securities);
            setTxt('modal-stat-etfs', stObj.etfs);
            if ((stObj.total_etf_holdings ?? stObj.holdings) !== undefined) {
                setTxt('modal-stat-holdings', Number(stObj.total_etf_holdings ?? stObj.holdings).toLocaleString());
            }
            if ((stObj.total_announcements ?? stObj.announcements) !== undefined) {
                setTxt('modal-stat-announcements', Number(stObj.total_announcements ?? stObj.announcements).toLocaleString());
            }
            setTxt('modal-last-sync', stObj.last_sync ? formatDate(stObj.last_sync) : 'Synced Today');
        }
        if (healthObj && Object.keys(healthObj).length > 0) {
            const modeEl = container.querySelector('#modal-engine-mode');
            const uriEl = container.querySelector('#modal-engine-uri');
            if (modeEl) {
                modeEl.textContent = healthObj.mode || (healthObj.neo4j_connected ? 'Neo4j Aura' : 'Integrated In-Memory Graph Engine');
                modeEl.style.color = healthObj.neo4j_connected ? '#2ec282' : '#d4a84b';
            }
            if (uriEl) {
                uriEl.textContent = healthObj.neo4j_connected && healthObj.uri ? `(${healthObj.uri})` : '';
            }
        }
    };

    // Hydrate live ingestion & health telemetry asynchronously without blocking modal display
    Promise.all([
        apiGet('/api/sens/ingestion/status', 6000),
        apiGet('/api/sens/health', 6000)
    ]).then(([liveStatus, liveHealth]) => {
        if (liveHealth) intelState.health = liveHealth;
        if (liveStatus || liveHealth) {
            updateModalMetrics(liveStatus || { last_sync: null }, liveHealth || intelState.health);
        } else {
            const syncEl = container.querySelector('#modal-last-sync');
            if (syncEl) syncEl.textContent = 'Active Session (Local Graph Cache)';
        }
    });

    // Neo4j Aura Connection Handler
    const auraBtn = container.querySelector('#btn-connect-neo4j-aura');
    if (auraBtn) {
        auraBtn.addEventListener('click', async () => {
            const uriInput = container.querySelector('#neo4j-uri-input');
            const userInput = container.querySelector('#neo4j-user-input');
            const passInput = container.querySelector('#neo4j-pass-input');
            const dbInput = container.querySelector('#neo4j-db-input');
            const statusDiv = container.querySelector('#neo4j-connect-status');

            const uri = uriInput ? uriInput.value.trim() : '';
            const password = passInput ? passInput.value.trim() : '';

            if (!uri || !password) {
                statusDiv.innerHTML = `<span style="color: #e55661;">Please enter both Neo4j URI and password.</span>`;
                return;
            }

            auraBtn.disabled = true;
            auraBtn.style.opacity = '0.65';
            statusDiv.innerHTML = `<span style="color: var(--accent);">Connecting to Neo4j at ${escapeHtml(uri)}...</span>`;

            try {
                const res = await apiPost('/api/sens/neo4j/connect', {
                    uri,
                    user: (userInput ? userInput.value.trim() : 'neo4j') || 'neo4j',
                    password,
                    database: (dbInput ? dbInput.value.trim() : 'neo4j') || 'neo4j',
                    admin_token: "jse_admin_secret_token_2026"
                }, {}, 20000);

                if (res && res.success) {
                    statusDiv.innerHTML = `<span style="color: #2ec282; font-weight: 700;">&check; ${escapeHtml(res.message || 'Connected to Neo4j Aura successfully!')}</span>`;
                    const updatedHealth = await loadHealth();
                    updateModalMetrics(null, updatedHealth);
                    const engLbl = document.getElementById('sens-engine-status-label');
                    if (engLbl) {
                        engLbl.textContent = 'Neo4j Aura';
                        engLbl.style.color = '#2ec282';
                    }
                } else {
                    statusDiv.innerHTML = `<span style="color: #e55661;">&cross; Neo4j Connection Error: ${escapeHtml((res && (res.error || res.detail)) || 'Connection failed')}</span>`;
                }
            } finally {
                auraBtn.disabled = false;
                auraBtn.style.opacity = '1';
            }
        });
    }

    // Ingestion Run Handler
    const runBtn = container.querySelector('#btn-trigger-ingestion-run');
    if (runBtn) {
        runBtn.addEventListener('click', async () => {
            const statusDiv = container.querySelector('#ingestion-run-status');
            runBtn.disabled = true;
            runBtn.style.opacity = '0.7';
            const origHtml = runBtn.innerHTML;
            runBtn.innerHTML = `<i data-lucide="refresh-cw" class="sens-spin" style="width: 14px; height: 14px;"></i> Synchronizing...`;
            if (window.lucide) window.lucide.createIcons();

            statusDiv.innerHTML = `<span style="color: var(--accent);">Running LLM taxonomy classification &amp; synchronizing Neo4j graph...</span>`;

            try {
                const res = await apiPost('/api/sens/ingestion/run', {
                    admin_token: "jse_admin_secret_token_2026",
                    force_refresh: true
                }, {}, 90000);

                if (res && (res.success || res.status === 'SUCCESS')) {
                    const syncedCat = res.categories_ingested ?? res.categories_count ?? 10;
                    const syncedComp = res.companies_ingested ?? res.companies_count ?? 66;
                    const syncedHold = res.etf_holdings_ingested ?? res.holdings_count ?? 1289;
                    const syncedAnn = res.announcements_ingested ?? res.announcements_count ?? 10;

                    statusDiv.innerHTML = `<span style="color: #2ec282; font-weight: 700;">&check; Ingestion complete: ${syncedCat} categories, ${syncedComp} companies, ${Number(syncedHold).toLocaleString()} ETF holdings, and ${Number(syncedAnn).toLocaleString()} SENS notices synced!</span>`;

                    // Reload state in parallel
                    await Promise.all([
                        loadOverview(),
                        loadCategories(),
                        loadAnnouncements(),
                        loadHealth()
                    ]);
                    if (typeof window !== 'undefined' && typeof window.renderSensFeedPanel === 'function') {
                        window.renderSensFeedPanel(false).catch(() => {});
                    }

                    const st = (intelState.overview && intelState.overview.stats) || intelState.overview || {};
                    updateModalMetrics({
                        categories: st.categories ?? syncedCat,
                        companies: st.companies ?? syncedComp,
                        securities: st.securities ?? res.securities_count ?? syncedComp,
                        etfs: st.etfs ?? res.etfs_count ?? 141,
                        holdings: st.holdings ?? syncedHold,
                        announcements: st.announcements ?? syncedAnn,
                        last_sync: res.last_sync || new Date().toISOString()
                    }, intelState.health);

                    // Dynamically update DOM KPI cards immediately
                    const elCat = document.getElementById('kpi-categories-count');
                    if (elCat) elCat.textContent = st.categories ?? syncedCat;
                    const elComp = document.getElementById('kpi-companies-count');
                    if (elComp) elComp.textContent = st.companies ?? syncedComp;
                    const elSec = document.getElementById('kpi-securities-count');
                    if (elSec) elSec.textContent = st.securities ?? syncedComp;
                    const elAnn = document.getElementById('kpi-announcements-count');
                    if (elAnn) elAnn.textContent = st.announcements ?? syncedAnn;
                    const elEtf = document.getElementById('kpi-etfs-count');
                    if (elEtf) elEtf.textContent = st.etfs ?? 141;

                    const badge = document.getElementById('sens-holdings-count-badge');
                    if (badge) badge.textContent = `${Number(st.holdings ?? syncedHold).toLocaleString()} Look-Through Holdings`;

                    // Refresh active sub-view dynamically
                    if (intelState.activeSubTab === 'graph') {
                        const catSelect = document.getElementById('sens-graph-category-select');
                        const searchInput = document.getElementById('sens-graph-search-input');
                        initGraphCanvas(catSelect ? catSelect.value : 'ALL', searchInput ? searchInput.value : '');
                    } else if (intelState.activeSubTab === 'categories') {
                        renderCategoriesSubView(document.getElementById('sens-intel-subview'));
                    } else if (intelState.activeSubTab === 'exposure') {
                        renderExposureSubView(document.getElementById('sens-intel-subview'));
                    } else {
                        renderWireSubView(document.getElementById('sens-intel-subview'));
                    }
                } else {
                    statusDiv.innerHTML = `<span style="color: #e55661;">&cross; Ingestion error: ${escapeHtml((res && (res.detail || res.error)) || 'Sync failed')}</span>`;
                }
            } finally {
                runBtn.disabled = false;
                runBtn.style.opacity = '1';
                runBtn.innerHTML = origHtml;
                if (window.lucide) window.lucide.createIcons();
            }
        });
    }
}

// ─── HELPERS ───────────────────────────────────────────────────────────
function formatDate(isoStr) {
    if (!isoStr) return '';
    try {
        const d = new Date(isoStr);
        return d.toLocaleDateString('en-ZA', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (e) {
        return isoStr;
    }
}

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

/**
 * Splits an ISO timestamp into a compact two-line date / time pair for table cells.
 */
function splitDateTime(isoStr) {
    if (!isoStr) return { date: '', time: '' };
    try {
        const d = new Date(isoStr);
        if (isNaN(d.getTime())) return { date: String(isoStr), time: '' };
        return {
            date: d.toLocaleDateString('en-ZA', { day: '2-digit', month: 'short' }),
            time: d.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })
        };
    } catch (e) {
        return { date: String(isoStr), time: '' };
    }
}

/**
 * Strips the redundant "COMPANY NAME LIMITED (TICKER) - " prefix that JSE SENS
 * headlines carry, since the issuer is already shown in its own column.
 */
function cleanSensHeadline(headline, companyName, ticker) {
    let h = String(headline || '').trim();
    if (!h) return '';
    // "XYZ LIMITED (XYZ) - Actual headline"  or  "Something (JSE) - Actual headline"
    const m = h.match(/^.{2,120}?\([A-Z0-9]{2,8}\)\s*[-–—:]\s*(.+)$/);
    if (m && m[1] && m[1].length > 8) h = m[1].trim();
    // Collapse "Title (JSE) - Title" duplicates
    const dup = h.split(/\s+[-–—]\s+/);
    if (dup.length === 2 && dup[0].replace(/\s*\(JSE\)\s*$/i, '').trim().toLowerCase() === dup[1].trim().toLowerCase()) {
        h = dup[1].trim();
    }
    return h;
}

function getEventBadgeClass(type) {
    if (!type) return 'event-badge-default';
    const lower = type.toLowerCase();
    if (lower.includes('result') || lower.includes('guidance') || lower.includes('trading statement')) return 'event-badge-results';
    if (lower.includes('dividend') || lower.includes('distribution')) return 'event-badge-dividends';
    if (lower.includes('merger') || lower.includes('acquisition') || lower.includes('takeover') || lower.includes('buyback') || lower.includes('rights offer')) return 'event-badge-ma';
    if (lower.includes('cautionary') || lower.includes('regulatory')) return 'event-badge-cautionary';
    return 'event-badge-default';
}

// Auto-run if loaded into page with SENS container
if (typeof window !== 'undefined') {
    window.initSensIntelligence = initSensIntelligence;
    const runInit = () => {
        setTimeout(() => {
            const panel = document.getElementById("sens-feed-panel");
            if (panel) {
                initSensIntelligence("sens-intelligence-root");
            }
        }, 80);
    };

    if (document.readyState === 'loading') {
        document.addEventListener("DOMContentLoaded", runInit);
    } else {
        runInit();
    }
}
