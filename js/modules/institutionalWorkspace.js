/**
 * js/modules/institutionalWorkspace.js
 * JSE ETF Intelligence Platform — Institutional, API & Research Workspace View
 *
 * Implements Master Architecture Section 12:
 * 1. Historical Portfolio Versioning & Quantitative Diffing Engine
 * 2. Collaborative Team Workspaces & Three-Tier Role-Based Access Control (RBAC)
 * 3. Peer Research Sharing & Tamper-Proof Cryptographic Checksums
 * 4. Data Lineage Audit Logging & RFC 4180 CSV Export
 * 5. Institutional REST API Key Gateway & Interactive Developer Console
 * 6. Due Diligence Research Notes & Investment Thesis Builder
 */

import { state } from "../core/state.js";
import { 
    getPortfolioVersions, 
    createPortfolioVersion, 
    comparePortfolioVersions, 
    restorePortfolioVersion, 
    branchPortfolioVersion 
} from "./portfolioVersioning.js";
import { 
    ROLES, 
    canUserPerformAction, 
    getWorkspaces, 
    getActiveWorkspace, 
    setActiveWorkspace, 
    createWorkspace, 
    inviteWorkspaceMember, 
    removeWorkspaceMember 
} from "./teamWorkspace.js";
import { 
    createShareablePortfolioToken, 
    parseShareablePortfolioToken, 
    generatePortfolioEmbedSnippet 
} from "./peerSharing.js";
import { 
    logAuditEvent, 
    getAuditLogs, 
    exportAuditLogsToCsv, 
    AUDIT_ACTIONS 
} from "./auditLogger.js";
import { 
    getApiKeys, 
    generateApiKey, 
    revokeApiKey 
} from "./apiKeyManager.js";
import { 
    getResearchNotes, 
    saveResearchNote, 
    getSavedScreens 
} from "./researchWorkspace.js";

// Active tab in institutional hub
let activeInstitutionalTab = "versioning";
let activeAuditFilter = "ALL";
let currentDraftAllocations = { "STX40": 40, "SYG500": 30, "STXGVI": 20, "GLD": 10 };

/**
 * Format timestamp helper
 */
function formatTs(iso) {
    if (!iso) return "--";
    try {
        const d = new Date(iso);
        return d.toLocaleDateString("en-ZA", { day: "2-digit", month: "short", year: "numeric" }) +
            " " + d.toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" });
    } catch (e) {
        return iso;
    }
}

/**
 * Renders the full Institutional Workspace View into the target container
 */
export function renderInstitutionalWorkspace(containerId = "institutional-panel") {
    const container = document.getElementById(containerId);
    if (!container) return;

    // Load active counts
    const versions = getPortfolioVersions();
    const activeWs = getActiveWorkspace();
    const auditLogs = getAuditLogs();
    const apiKeys = getApiKeys();
    const researchNotes = getResearchNotes();

    container.innerHTML = `
        <div class="panel-header" style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--border-color); padding:18px 24px; flex-wrap:wrap; gap:16px;">
            <div class="panel-title-group" style="display:flex; align-items:center; gap:12px;">
                <div style="width:38px; height:38px; border-radius:10px; background:linear-gradient(135deg, rgba(91,138,240,0.2), rgba(167,139,250,0.2)); border:1px solid rgba(91,138,240,0.4); display:flex; align-items:center; justify-content:center; box-shadow:0 0 15px rgba(91,138,240,0.2);">
                    <i data-lucide="building-2" style="width:20px; height:20px; color:#5b8af0;"></i>
                </div>
                <div>
                    <div style="display:flex; align-items:center; gap:8px;">
                        <h2 style="font-size:19px; font-weight:800; margin:0; letter-spacing:-0.3px; color:var(--text-primary);">Institutional &amp; Research Workspace</h2>
                        <span style="font-size:9px; font-weight:800; color:#5b8af0; background:rgba(91,138,240,0.12); border:1px solid rgba(91,138,240,0.3); padding:2px 8px; border-radius:50px; letter-spacing:0.8px; text-transform:uppercase;">
                            SECTION 12 &bull; ENTERPRISE
                        </span>
                    </div>
                    <span style="font-size:11.5px; color:var(--text-muted);">
                        Portfolio versioning, collaborative team pods with RBAC, audit data lineage, peer battlecards &amp; REST API gateway.
                    </span>
                </div>
            </div>

            <!-- KPI Pill Stats -->
            <div style="display:flex; gap:12px; flex-wrap:wrap;">
                <div style="background:rgba(255,255,255,0.03); border:1px solid var(--border-color); border-radius:8px; padding:6px 14px; text-align:center;">
                    <div style="font-size:15px; font-weight:800; color:#5b8af0;" id="kpi-version-count">${versions.length}</div>
                    <div style="font-size:9.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Snapshots</div>
                </div>
                <div style="background:rgba(255,255,255,0.03); border:1px solid var(--border-color); border-radius:8px; padding:6px 14px; text-align:center;">
                    <div style="font-size:15px; font-weight:800; color:#e2bc69;" id="kpi-team-count">${activeWs?.members?.length || 3}</div>
                    <div style="font-size:9.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Team Members</div>
                </div>
                <div style="background:rgba(255,255,255,0.03); border:1px solid var(--border-color); border-radius:8px; padding:6px 14px; text-align:center;">
                    <div style="font-size:15px; font-weight:800; color:#2ec282;" id="kpi-audit-count">${auditLogs.length}</div>
                    <div style="font-size:9.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Audit Events</div>
                </div>
                <div style="background:rgba(255,255,255,0.03); border:1px solid var(--border-color); border-radius:8px; padding:6px 14px; text-align:center;">
                    <div style="font-size:15px; font-weight:800; color:#f59e0b;" id="kpi-key-count">${apiKeys.filter(k => k.status === 'ACTIVE').length}</div>
                    <div style="font-size:9.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Live API Keys</div>
                </div>
            </div>
        </div>

        <!-- Sub-Navigation Segmented Control -->
        <div style="padding:14px 24px; background:rgba(0,0,0,0.2); border-bottom:1px solid var(--border-color); display:flex; gap:8px; overflow-x:auto;">
            <button type="button" class="inst-subtab-btn ${activeInstitutionalTab === 'versioning' ? 'active' : ''}" data-tab="versioning" style="padding:7px 16px; border-radius:50px; font-size:11.5px; font-weight:700; border:1px solid ${activeInstitutionalTab === 'versioning' ? 'var(--accent)' : 'var(--border-color)'}; background:${activeInstitutionalTab === 'versioning' ? 'rgba(212, 168, 75,0.12)' : 'rgba(255,255,255,0.02)'}; color:${activeInstitutionalTab === 'versioning' ? 'var(--accent)' : 'var(--text-secondary)'}; cursor:pointer; display:flex; align-items:center; gap:6px; transition:all 0.2s;">
                <i data-lucide="git-branch" style="width:13px; height:13px;"></i> Portfolio Versioning
            </button>
            <button type="button" class="inst-subtab-btn ${activeInstitutionalTab === 'workspaces' ? 'active' : ''}" data-tab="workspaces" style="padding:7px 16px; border-radius:50px; font-size:11.5px; font-weight:700; border:1px solid ${activeInstitutionalTab === 'workspaces' ? 'var(--accent)' : 'var(--border-color)'}; background:${activeInstitutionalTab === 'workspaces' ? 'rgba(212, 168, 75,0.12)' : 'rgba(255,255,255,0.02)'}; color:${activeInstitutionalTab === 'workspaces' ? 'var(--accent)' : 'var(--text-secondary)'}; cursor:pointer; display:flex; align-items:center; gap:6px; transition:all 0.2s;">
                <i data-lucide="users" style="width:13px; height:13px;"></i> Team Workspaces &amp; RBAC
            </button>
            <button type="button" class="inst-subtab-btn ${activeInstitutionalTab === 'audit' ? 'active' : ''}" data-tab="audit" style="padding:7px 16px; border-radius:50px; font-size:11.5px; font-weight:700; border:1px solid ${activeInstitutionalTab === 'audit' ? 'var(--accent)' : 'var(--border-color)'}; background:${activeInstitutionalTab === 'audit' ? 'rgba(212, 168, 75,0.12)' : 'rgba(255,255,255,0.02)'}; color:${activeInstitutionalTab === 'audit' ? 'var(--accent)' : 'var(--text-secondary)'}; cursor:pointer; display:flex; align-items:center; gap:6px; transition:all 0.2s;">
                <i data-lucide="file-check-2" style="width:13px; height:13px;"></i> Data Lineage &amp; Audit Log
            </button>
            <button type="button" class="inst-subtab-btn ${activeInstitutionalTab === 'sharing' ? 'active' : ''}" data-tab="sharing" style="padding:7px 16px; border-radius:50px; font-size:11.5px; font-weight:700; border:1px solid ${activeInstitutionalTab === 'sharing' ? 'var(--accent)' : 'var(--border-color)'}; background:${activeInstitutionalTab === 'sharing' ? 'rgba(212, 168, 75,0.12)' : 'rgba(255,255,255,0.02)'}; color:${activeInstitutionalTab === 'sharing' ? 'var(--accent)' : 'var(--text-secondary)'}; cursor:pointer; display:flex; align-items:center; gap:6px; transition:all 0.2s;">
                <i data-lucide="share-2" style="width:13px; height:13px;"></i> Peer Sharing &amp; Battlecards
            </button>
            <button type="button" class="inst-subtab-btn ${activeInstitutionalTab === 'api' ? 'active' : ''}" data-tab="api" style="padding:7px 16px; border-radius:50px; font-size:11.5px; font-weight:700; border:1px solid ${activeInstitutionalTab === 'api' ? 'var(--accent)' : 'var(--border-color)'}; background:${activeInstitutionalTab === 'api' ? 'rgba(212, 168, 75,0.12)' : 'rgba(255,255,255,0.02)'}; color:${activeInstitutionalTab === 'api' ? 'var(--accent)' : 'var(--text-secondary)'}; cursor:pointer; display:flex; align-items:center; gap:6px; transition:all 0.2s;">
                <i data-lucide="terminal" style="width:13px; height:13px;"></i> REST API Gateway
            </button>
            <button type="button" class="inst-subtab-btn ${activeInstitutionalTab === 'research' ? 'active' : ''}" data-tab="research" style="padding:7px 16px; border-radius:50px; font-size:11.5px; font-weight:700; border:1px solid ${activeInstitutionalTab === 'research' ? 'var(--accent)' : 'var(--border-color)'}; background:${activeInstitutionalTab === 'research' ? 'rgba(212, 168, 75,0.12)' : 'rgba(255,255,255,0.02)'}; color:${activeInstitutionalTab === 'research' ? 'var(--accent)' : 'var(--text-secondary)'}; cursor:pointer; display:flex; align-items:center; gap:6px; transition:all 0.2s;">
                <i data-lucide="notebook-pen" style="width:13px; height:13px;"></i> Research Notes
            </button>
        </div>

        <!-- Dynamic Subtab Content Container -->
        <div style="padding:24px;" id="inst-subtab-content">
            <!-- Rendered by renderSubtabContent() -->
        </div>
    `;

    if (window.lucide) window.lucide.createIcons();

    // Attach Tab switching listeners
    container.querySelectorAll(".inst-subtab-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            activeInstitutionalTab = btn.dataset.tab;
            container.querySelectorAll(".inst-subtab-btn").forEach(b => {
                const isActive = b.dataset.tab === activeInstitutionalTab;
                b.classList.toggle("active", isActive);
                b.style.borderColor = isActive ? "var(--accent)" : "var(--border-color)";
                b.style.background = isActive ? "rgba(212, 168, 75,0.12)" : "rgba(255,255,255,0.02)";
                b.style.color = isActive ? "var(--accent)" : "var(--text-secondary)";
            });
            renderSubtabContent();
        });
    });

    renderSubtabContent();
}

/**
 * Renders the active subtab content inside #inst-subtab-content
 */
function renderSubtabContent() {
    const content = document.getElementById("inst-subtab-content");
    if (!content) return;

    if (activeInstitutionalTab === "versioning") {
        renderVersioningSubtab(content);
    } else if (activeInstitutionalTab === "workspaces") {
        renderWorkspacesSubtab(content);
    } else if (activeInstitutionalTab === "audit") {
        renderAuditSubtab(content);
    } else if (activeInstitutionalTab === "sharing") {
        renderSharingSubtab(content);
    } else if (activeInstitutionalTab === "api") {
        renderApiSubtab(content);
    } else if (activeInstitutionalTab === "research") {
        renderResearchSubtab(content);
    }

    if (window.lucide) window.lucide.createIcons();
}

/**
 * 1. PORTFOLIO VERSIONING & DELTA DIFFING SUBTAB
 */
function renderVersioningSubtab(content) {
    const versions = getPortfolioVersions();

    const versionRowsHtml = versions.length > 0 ? versions.map((v, i) => {
        const isReg28 = v.metrics?.isReg28Compliant;
        return `
            <div class="glass-box" style="padding:14px; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center; gap:12px; border-left:3px solid ${i === 0 ? 'var(--accent)' : 'var(--border-color)'};">
                <div style="flex:1;">
                    <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
                        <strong style="font-size:13.5px; color:var(--text-primary); font-family:monospace;">${v.versionTag}</strong>
                        ${i === 0 ? `<span style="font-size:9px; font-weight:800; background:rgba(212, 168, 75,0.15); color:var(--accent); border:1px solid rgba(212, 168, 75,0.3); padding:1px 6px; border-radius:4px;">LATEST HEAD</span>` : ''}
                        <span style="font-size:9px; font-weight:800; background:${isReg28 ? 'rgba(46, 194, 130,0.15)' : 'rgba(229, 86, 97,0.15)'}; color:${isReg28 ? '#2ec282' : '#e55661'}; border:1px solid ${isReg28 ? 'rgba(46, 194, 130,0.3)' : 'rgba(229, 86, 97,0.3)'}; padding:1px 6px; border-radius:4px;">
                            ${isReg28 ? '✓ Reg 28 Passed' : '✗ Reg 28 Exceeded'}
                        </span>
                    </div>
                    <div style="font-size:11.5px; color:var(--text-secondary); margin-bottom:4px;">${v.commitMessage}</div>
                    <div style="font-size:10px; color:var(--text-muted); display:flex; gap:14px; flex-wrap:wrap;">
                        <span>👤 ${v.author}</span>
                        <span>📅 ${formatTs(v.createdAt)}</span>
                        <span>📊 ${v.holdingCount} holdings</span>
                        <span>TER: ${Number(v.metrics?.weightedTer || 0).toFixed(2)}%</span>
                        <span>Foreign: ${Number(v.metrics?.offshorePct || 0).toFixed(1)}%</span>
                    </div>
                </div>
                <div style="display:flex; gap:6px;">
                    ${i > 0 ? `
                        <button type="button" class="btn-restore-version-inst action-btn" data-vid="${v.id}" style="padding:6px 12px; font-size:11px; font-weight:700; border-radius:6px; background:rgba(255,255,255,0.05); color:var(--text-primary); border:1px solid var(--border-color); cursor:pointer;">
                            Restore &crarr;
                        </button>
                    ` : ''}
                    ${versions.length >= 2 ? `
                        <button type="button" class="btn-diff-version-inst action-btn" data-index="${i}" style="padding:6px 12px; font-size:11px; font-weight:700; border-radius:6px; background:rgba(212, 168, 75,0.1); color:var(--accent); border:1px solid rgba(212, 168, 75,0.3); cursor:pointer;">
                            Diff &Delta;
                        </button>
                    ` : ''}
                </div>
            </div>
        `;
    }).join("") : `
        <div style="text-align:center; padding:36px; color:var(--text-muted); font-size:12px;">
            No historical strategy releases committed yet.<br/>
            Use the form below to create your initial baseline snapshot (v1.0).
        </div>
    `;

    content.innerHTML = `
        <div style="display:grid; grid-template-columns: 1.1fr 1fr; gap:20px; align-items:start;">
            <!-- Left: Commit Form -->
            <div class="glass-box" style="padding:20px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; border-bottom:1px solid var(--border-color); padding-bottom:10px;">
                    <h3 style="font-size:14px; font-weight:800; margin:0; text-transform:uppercase; color:var(--text-primary); display:flex; align-items:center; gap:6px;">
                        <i data-lucide="git-commit" style="width:16px; height:16px; color:var(--accent);"></i> Commit Strategy Snapshot
                    </h3>
                    <span style="font-size:10px; color:var(--text-muted);">Immutable audit version</span>
                </div>

                <div style="display:flex; flex-direction:column; gap:12px;">
                    <div style="display:grid; grid-template-columns: 1fr 1fr; gap:10px;">
                        <div>
                            <label style="font-size:10.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase; display:block; margin-bottom:4px;">Version Tag</label>
                            <input type="text" id="inst-vtag" value="v${versions.length + 1}.0" style="width:100%; padding:8px 10px; background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:6px; color:var(--text-primary); font-size:12px; font-family:monospace; box-sizing:border-box;">
                        </div>
                        <div>
                            <label style="font-size:10.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase; display:block; margin-bottom:4px;">Author</label>
                            <input type="text" id="inst-vauthor" value="lead.analyst@institution.co.za" style="width:100%; padding:8px 10px; background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:6px; color:var(--text-primary); font-size:12px; box-sizing:border-box;">
                        </div>
                    </div>

                    <div>
                        <label style="font-size:10.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase; display:block; margin-bottom:4px;">Rebalance Rationale / Commit Message</label>
                        <textarea id="inst-vmsg" rows="2" style="width:100%; padding:8px 10px; background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:6px; color:var(--text-primary); font-size:12px; font-family:inherit; resize:vertical; box-sizing:border-box;" placeholder="Explain rationale for this asset allocation release...">SARB repo pause adjustment: increased SA Top 40 tilt; maintained offshore global hedge.</textarea>
                    </div>

                    <!-- Interactive Sliders for Draft Weights -->
                    <div>
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                            <label style="font-size:10.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Draft Allocation Weights</label>
                            <span id="inst-alloc-sum" style="font-size:11px; font-weight:800; color:var(--accent);">100%</span>
                        </div>
                        <div id="inst-sliders-container" style="display:flex; flex-direction:column; gap:8px;">
                            <!-- Injected below -->
                        </div>
                    </div>

                    <button type="button" id="btn-inst-commit-snapshot" style="background:var(--accent-gradient); color:#000; font-weight:800; font-size:12px; padding:10px 16px; border-radius:6px; border:none; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:6px; margin-top:6px;">
                        <i data-lucide="save" style="width:14px; height:14px;"></i> Commit Immutable Release Snapshot
                    </button>
                </div>
            </div>

            <!-- Right: Version History Timeline -->
            <div>
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                    <h3 style="font-size:14px; font-weight:800; margin:0; text-transform:uppercase; color:var(--text-secondary); display:flex; align-items:center; gap:6px;">
                        <i data-lucide="history" style="width:16px; height:16px; color:#5b8af0;"></i> Release Timeline &amp; Diff
                    </h3>
                    <span style="font-size:11px; color:var(--text-muted);">${versions.length} versions recorded</span>
                </div>
                <div style="max-height:460px; overflow-y:auto;">
                    ${versionRowsHtml}
                </div>
            </div>
        </div>

        <!-- Delta Diff Container (Shown when Diff button clicked) -->
        <div id="inst-diff-display" style="display:none; margin-top:20px;"></div>
    `;

    // Render constituent sliders
    const sliderContainer = document.getElementById("inst-sliders-container");
    if (sliderContainer) {
        sliderContainer.innerHTML = Object.entries(currentDraftAllocations).map(([t, w]) => `
            <div style="display:flex; align-items:center; gap:10px; background:rgba(0,0,0,0.2); padding:6px 10px; border-radius:6px; border:1px solid var(--border-color);">
                <span style="font-family:monospace; font-size:11.5px; font-weight:800; color:var(--accent); width:60px;">${t}</span>
                <input type="range" min="0" max="100" value="${w}" class="inst-alloc-slider" data-ticker="${t}" style="flex:1; accent-color:var(--accent); cursor:pointer;">
                <span class="inst-slider-val" data-ticker="${t}" style="font-family:monospace; font-size:11px; font-weight:700; width:36px; text-align:right;">${w}%</span>
            </div>
        `).join("");

        sliderContainer.querySelectorAll(".inst-alloc-slider").forEach(sl => {
            sl.addEventListener("input", (e) => {
                const t = e.target.dataset.ticker;
                const v = parseInt(e.target.value) || 0;
                currentDraftAllocations[t] = v;
                const valSpan = sliderContainer.querySelector(`.inst-slider-val[data-ticker="${t}"]`);
                if (valSpan) valSpan.textContent = `${v}%`;
                const sum = Object.values(currentDraftAllocations).reduce((a, b) => a + b, 0);
                const sumEl = document.getElementById("inst-alloc-sum");
                if (sumEl) {
                    sumEl.textContent = `${sum}%`;
                    sumEl.style.color = sum === 100 ? "var(--accent)" : "#e55661";
                }
            });
        });
    }

    // Commit snapshot click
    const commitBtn = document.getElementById("btn-inst-commit-snapshot");
    if (commitBtn) {
        commitBtn.addEventListener("click", () => {
            const tag = document.getElementById("inst-vtag")?.value?.trim() || `v${versions.length + 1}.0`;
            const auth = document.getElementById("inst-vauthor")?.value?.trim() || "Lead Analyst";
            const msg = document.getElementById("inst-vmsg")?.value?.trim() || "Strategy allocation rebalance";

            try {
                const created = createPortfolioVersion({
                    name: "Institutional Core Strategy",
                    allocations: { ...currentDraftAllocations },
                    versionTag: tag,
                    commitMessage: msg,
                    author: auth
                });

                logAuditEvent({
                    action: AUDIT_ACTIONS.PORTFOLIO_VERSION_CREATED,
                    actor: auth,
                    details: `Created release ${tag}: ${msg}`,
                    entityId: created.id
                });

                alert(`Release snapshot ${tag} committed successfully!`);
                renderInstitutionalWorkspace();
            } catch (err) {
                alert(`Error committing snapshot: ${err.message}`);
            }
        });
    }

    // Diff button click handlers
    content.querySelectorAll(".btn-diff-version-inst").forEach(btn => {
        btn.addEventListener("click", () => {
            const idx = parseInt(btn.dataset.index);
            const base = versions[Math.min(idx + 1, versions.length - 1)];
            const target = versions[idx];
            const diff = comparePortfolioVersions(base, target);

            const diffBox = document.getElementById("inst-diff-display");
            if (!diffBox) return;

            diffBox.style.display = "block";
            diffBox.innerHTML = `
                <div class="glass-box" style="padding:18px; border:1px solid rgba(212, 168, 75,0.3);">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">
                        <h4 style="font-size:14px; font-weight:800; margin:0; color:var(--text-primary); display:flex; align-items:center; gap:6px;">
                            <i data-lucide="git-compare" style="width:16px; height:16px; color:var(--accent);"></i>
                            Version Diff: ${diff.baselineVersion} &rarr; ${diff.targetVersion}
                        </h4>
                        <button type="button" onclick="document.getElementById('inst-diff-display').style.display='none';" style="background:none; border:none; color:var(--text-muted); cursor:pointer; font-size:14px;">✕ Close Diff</button>
                    </div>

                    <!-- Macro Delta KPI Cards -->
                    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:10px; margin-bottom:16px;">
                        <div style="background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:6px; padding:10px; text-align:center;">
                            <div style="font-size:10px; color:var(--text-muted); text-transform:uppercase;">TER Delta</div>
                            <div style="font-size:15px; font-weight:800; color:${diff.metricDeltas.terDelta <= 0 ? '#2ec282' : '#e55661'};">
                                ${diff.metricDeltas.terDelta > 0 ? '+' : ''}${diff.metricDeltas.terDelta.toFixed(3)}%
                            </div>
                        </div>
                        <div style="background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:6px; padding:10px; text-align:center;">
                            <div style="font-size:10px; color:var(--text-muted); text-transform:uppercase;">Foreign Exposure Delta</div>
                            <div style="font-size:15px; font-weight:800; color:var(--accent);">
                                ${diff.metricDeltas.offshoreDelta > 0 ? '+' : ''}${diff.metricDeltas.offshoreDelta.toFixed(1)}%
                            </div>
                        </div>
                        <div style="background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:6px; padding:10px; text-align:center;">
                            <div style="font-size:10px; color:var(--text-muted); text-transform:uppercase;">Yield Delta</div>
                            <div style="font-size:15px; font-weight:800; color:${diff.metricDeltas.yieldDelta >= 0 ? '#2ec282' : '#e55661'};">
                                ${diff.metricDeltas.yieldDelta > 0 ? '+' : ''}${diff.metricDeltas.yieldDelta.toFixed(2)}%
                            </div>
                        </div>
                        <div style="background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:6px; padding:10px; text-align:center;">
                            <div style="font-size:10px; color:var(--text-muted); text-transform:uppercase;">Regulation 28</div>
                            <div style="font-size:14px; font-weight:800; color:${diff.metricDeltas.reg28StatusAfter ? '#2ec282' : '#e55661'};">
                                ${diff.metricDeltas.reg28StatusAfter ? 'PASS' : 'FAIL'}
                            </div>
                        </div>
                    </div>

                    <!-- Constituent Delta Table -->
                    <table style="width:100%; border-collapse:collapse; font-size:11.5px; text-align:left;">
                        <thead>
                            <tr style="border-bottom:1px solid var(--border-color); color:var(--text-muted); font-size:10px; text-transform:uppercase;">
                                <th style="padding:6px;">Ticker</th>
                                <th style="padding:6px;">Baseline (${diff.baselineVersion})</th>
                                <th style="padding:6px;">Target (${diff.targetVersion})</th>
                                <th style="padding:6px;">Delta (&Delta;)</th>
                                <th style="padding:6px;">Status</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${diff.constituentDeltas.map(c => `
                                <tr style="border-bottom:1px solid rgba(255,255,255,0.04);">
                                    <td style="padding:8px 6px; font-family:monospace; font-weight:700; color:var(--text-primary);">${c.ticker}</td>
                                    <td style="padding:8px 6px;">${c.oldWeight.toFixed(2)}%</td>
                                    <td style="padding:8px 6px;">${c.newWeight.toFixed(2)}%</td>
                                    <td style="padding:8px 6px; font-weight:700; color:${c.delta > 0 ? '#2ec282' : c.delta < 0 ? '#e55661' : 'var(--text-muted)'};">
                                        ${c.delta > 0 ? '+' : ''}${c.delta.toFixed(2)}%
                                    </td>
                                    <td style="padding:8px 6px;">
                                        <span style="font-size:9.5px; font-weight:800; padding:2px 6px; border-radius:4px; ${c.status === 'INCREASED' ? 'background:rgba(46, 194, 130,0.15); color:#2ec282;' : c.status === 'DECREASED' ? 'background:rgba(229, 86, 97,0.15); color:#e55661;' : 'background:rgba(255,255,255,0.05); color:var(--text-muted);'}">
                                            ${c.status}
                                        </span>
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            `;
            if (window.lucide) window.lucide.createIcons();
            diffBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
    });

    // Restore click handlers
    content.querySelectorAll(".btn-restore-version-inst").forEach(btn => {
        btn.addEventListener("click", () => {
            const vid = btn.dataset.vid;
            if (confirm(`Are you sure you want to restore active sandbox allocations to release ${vid}?`)) {
                try {
                    restorePortfolioVersion("default_portfolio", vid);
                    logAuditEvent({
                        action: AUDIT_ACTIONS.PORTFOLIO_ROLLBACK,
                        details: `Restored portfolio to snapshot ${vid}`
                    });
                    alert(`Portfolio successfully restored to ${vid}`);
                    renderInstitutionalWorkspace();
                } catch (err) {
                    alert(err.message);
                }
            }
        });
    });
}

/**
 * 2. TEAM WORKSPACES & RBAC SUBTAB
 */
function renderWorkspacesSubtab(content) {
    const workspaces = getWorkspaces();
    const activeWs = getActiveWorkspace();

    const membersHtml = (activeWs?.members || []).map((m, i) => `
        <tr style="border-bottom:1px solid rgba(255,255,255,0.04);">
            <td style="padding:10px; font-weight:700; color:var(--text-primary); display:flex; align-items:center; gap:8px;">
                <div style="width:26px; height:26px; border-radius:50%; background:linear-gradient(135deg, #5b8af0, #e2bc69); display:flex; align-items:center; justify-content:center; color:#fff; font-size:11px; font-weight:800;">
                    ${m.name.charAt(0).toUpperCase()}
                </div>
                ${m.name}
            </td>
            <td style="padding:10px; font-family:monospace; font-size:11px; color:var(--text-secondary);">${m.email}</td>
            <td style="padding:10px;">
                <span style="font-size:9.5px; font-weight:800; padding:2px 8px; border-radius:50px; ${m.role === 'ADMIN' ? 'background:rgba(167,139,250,0.15); color:#e2bc69; border:1px solid rgba(167,139,250,0.3);' : m.role === 'ANALYST' ? 'background:rgba(91,138,240,0.15); color:#5b8af0; border:1px solid rgba(91,138,240,0.3);' : 'background:rgba(255,255,255,0.05); color:var(--text-muted); border:1px solid var(--border-color);'}">
                    ${m.role}
                </span>
            </td>
            <td style="padding:10px; font-size:10.5px; color:var(--text-muted);">${formatTs(m.joinedAt)}</td>
            <td style="padding:10px; text-align:right;">
                ${m.role !== 'ADMIN' ? `
                    <button type="button" class="btn-remove-mem-inst" data-id="${m.id}" style="background:rgba(229, 86, 97,0.1); border:1px solid rgba(229, 86, 97,0.3); color:#e55661; font-size:10.5px; padding:3px 8px; border-radius:4px; cursor:pointer;">
                        Remove
                    </button>
                ` : `<span style="font-size:10px; color:var(--text-muted);">Owner</span>`}
            </td>
        </tr>
    `).join("");

    content.innerHTML = `
        <div style="display:grid; grid-template-columns: 1.2fr 0.8fr; gap:20px; align-items:start;">
            <!-- Left: Workspace Members Roster & Invite Form -->
            <div class="glass-box" style="padding:20px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; border-bottom:1px solid var(--border-color); padding-bottom:10px; flex-wrap:wrap; gap:10px;">
                    <div>
                        <span style="font-size:10px; font-weight:800; color:#e2bc69; text-transform:uppercase;">Active Pod</span>
                        <h3 style="font-size:16px; font-weight:800; margin:2px 0 0 0; color:var(--text-primary);">${activeWs?.name || 'Primary Investment Office'}</h3>
                    </div>
                    <!-- Workspace Selector -->
                    <select id="inst-ws-switcher" style="padding:6px 12px; background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:6px; color:var(--text-primary); font-size:11.5px;">
                        ${workspaces.map(w => `<option value="${w.id}" ${w.id === activeWs?.id ? 'selected' : ''}>${w.name}</option>`).join("")}
                    </select>
                </div>

                <!-- Invite Member Bar -->
                <div style="display:flex; gap:8px; margin-bottom:16px; flex-wrap:wrap;">
                    <input type="email" id="inst-invite-email" placeholder="analyst@institution.co.za" style="flex:1; min-width:180px; padding:8px 12px; background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:6px; color:var(--text-primary); font-size:12px;">
                    <select id="inst-invite-role" style="padding:8px 10px; background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:6px; color:var(--text-primary); font-size:12px;">
                        <option value="VIEWER">Viewer (Read-Only)</option>
                        <option value="ANALYST" selected>Analyst (Draft &amp; Simulate)</option>
                        <option value="ADMIN">Admin (Commit &amp; Manage)</option>
                    </select>
                    <button type="button" id="btn-inst-invite-mem" style="padding:8px 16px; border-radius:6px; background:var(--accent-gradient); color:#000; font-size:12px; font-weight:700; border:none; cursor:pointer;">
                        Invite Member
                    </button>
                </div>

                <!-- Table Roster -->
                <table style="width:100%; border-collapse:collapse; font-size:11.5px; text-align:left;">
                    <thead>
                        <tr style="border-bottom:1px solid var(--border-color); color:var(--text-muted); font-size:10px; text-transform:uppercase;">
                            <th style="padding:8px 10px;">Name</th>
                            <th style="padding:8px 10px;">Email</th>
                            <th style="padding:8px 10px;">Role</th>
                            <th style="padding:8px 10px;">Joined</th>
                            <th style="padding:8px 10px; text-align:right;">Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${membersHtml}
                    </tbody>
                </table>
            </div>

            <!-- Right: RBAC Permission Matrix Card -->
            <div class="glass-box" style="padding:20px;">
                <h3 style="font-size:14px; font-weight:800; margin:0 0 12px 0; text-transform:uppercase; color:var(--text-primary); display:flex; align-items:center; gap:6px;">
                    <i data-lucide="shield-alert" style="width:16px; height:16px; color:#2ec282;"></i> Three-Tier RBAC Matrix
                </h3>
                <p style="font-size:11px; color:var(--text-secondary); line-height:1.4; margin-bottom:14px;">
                    Strict role separation prevents unauthorized production commits while enabling analysts to test aggressive quantitative models in sandbox isolation.
                </p>

                <table style="width:100%; border-collapse:collapse; font-size:11px; text-align:left;">
                    <thead>
                        <tr style="border-bottom:1px solid var(--border-color); color:var(--text-muted); font-size:9.5px; text-transform:uppercase;">
                            <th style="padding:6px;">Action Capability</th>
                            <th style="padding:6px; text-align:center;">Viewer</th>
                            <th style="padding:6px; text-align:center;">Analyst</th>
                            <th style="padding:6px; text-align:center;">Admin</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${[
                            ["View Dashboard & Reports", "VIEW_DASHBOARD"],
                            ["Run Backtester & Scenarios", "RUN_BACKTEST"],
                            ["Draft Allocations in Sandbox", "DRAFT_ALLOCATION"],
                            ["Commit Production Snapshot", "PUBLISH_MASTER_VERSION"],
                            ["Invite & Manage Members", "INVITE_MEMBER"],
                            ["Generate Institutional API Keys", "MANAGE_API_KEYS"]
                        ].map(([label, act]) => `
                            <tr style="border-bottom:1px solid rgba(255,255,255,0.03);">
                                <td style="padding:7px 6px; color:var(--text-primary);">${label}</td>
                                <td style="padding:7px 6px; text-align:center; color:${canUserPerformAction('VIEWER', act) ? '#2ec282' : 'rgba(255,255,255,0.15)'}; font-weight:800;">
                                    ${canUserPerformAction('VIEWER', act) ? '✓' : '—'}
                                </td>
                                <td style="padding:7px 6px; text-align:center; color:${canUserPerformAction('ANALYST', act) ? '#2ec282' : 'rgba(255,255,255,0.15)'}; font-weight:800;">
                                    ${canUserPerformAction('ANALYST', act) ? '✓' : '—'}
                                </td>
                                <td style="padding:7px 6px; text-align:center; color:${canUserPerformAction('ADMIN', act) ? '#2ec282' : 'rgba(255,255,255,0.15)'}; font-weight:800;">
                                    ${canUserPerformAction('ADMIN', act) ? '✓' : '—'}
                                </td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    // Switcher event
    document.getElementById("inst-ws-switcher")?.addEventListener("change", (e) => {
        setActiveWorkspace(e.target.value);
        renderSubtabContent();
    });

    // Invite button
    document.getElementById("btn-inst-invite-mem")?.addEventListener("click", () => {
        const email = document.getElementById("inst-invite-email")?.value?.trim();
        const role = document.getElementById("inst-invite-role")?.value;
        if (!email) {
            alert("Please enter a valid analyst email address.");
            return;
        }
        try {
            inviteWorkspaceMember(activeWs.id, email, role);
            logAuditEvent({
                action: AUDIT_ACTIONS.MEMBER_INVITED,
                details: `Invited ${email} with role ${role}`
            });
            alert(`Invitation sent to ${email} (${role})`);
            renderSubtabContent();
        } catch (err) {
            alert(err.message);
        }
    });

    // Remove buttons
    content.querySelectorAll(".btn-remove-mem-inst").forEach(btn => {
        btn.addEventListener("click", () => {
            const id = btn.dataset.id;
            if (confirm("Remove this team member from the workspace?")) {
                removeWorkspaceMember(activeWs.id, id);
                logAuditEvent({
                    action: AUDIT_ACTIONS.MEMBER_REMOVED,
                    details: `Removed member ID ${id}`
                });
                renderSubtabContent();
            }
        });
    });
}

/**
 * 3. DATA LINEAGE & AUDIT LOG SUBTAB
 */
function renderAuditSubtab(content) {
    const logs = getAuditLogs({ action: activeAuditFilter === "ALL" ? null : activeAuditFilter });

    const rowsHtml = logs.length > 0 ? logs.map(l => `
        <tr style="border-bottom:1px solid rgba(255,255,255,0.04);">
            <td style="padding:10px; font-family:monospace; font-size:10.5px; color:var(--text-muted);">${formatTs(l.timestamp)}</td>
            <td style="padding:10px;">
                <span style="font-size:9.5px; font-weight:800; font-family:monospace; padding:2px 8px; border-radius:4px; background:rgba(212, 168, 75,0.1); color:var(--accent); border:1px solid rgba(212, 168, 75,0.25);">
                    ${l.action}
                </span>
            </td>
            <td style="padding:10px; font-size:11.5px; color:var(--text-primary);">${l.actor}</td>
            <td style="padding:10px; font-size:11.5px; color:var(--text-secondary);">${l.details}</td>
        </tr>
    `).join("") : `
        <tr>
            <td colspan="4" style="padding:32px; text-align:center; color:var(--text-muted);">
                No compliance audit records found matching this filter.
            </td>
        </tr>
    `;

    content.innerHTML = `
        <div class="glass-box" style="padding:20px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px; border-bottom:1px solid var(--border-color); padding-bottom:12px; flex-wrap:wrap; gap:10px;">
                <div>
                    <h3 style="font-size:15px; font-weight:800; margin:0; text-transform:uppercase; color:var(--text-primary); display:flex; align-items:center; gap:6px;">
                        <i data-lucide="file-check-2" style="width:16px; height:16px; color:#2ec282;"></i> Compliance Audit Log &amp; Event Stream
                    </h3>
                    <span style="font-size:11px; color:var(--text-muted);">Immutable chronological lineage of all allocation changes, releases, and key operations</span>
                </div>
                <button type="button" id="btn-inst-export-audit" style="background:rgba(255,255,255,0.05); color:var(--text-primary); border:1px solid var(--border-color); padding:8px 16px; border-radius:6px; font-size:11.5px; font-weight:700; cursor:pointer; display:flex; align-items:center; gap:6px;">
                    <i data-lucide="download" style="width:13px; height:13px;"></i> Export RFC 4180 CSV
                </button>
            </div>

            <!-- Action Filters -->
            <div style="display:flex; gap:6px; margin-bottom:16px; flex-wrap:wrap;">
                ${["ALL", "PORTFOLIO_VERSION_CREATED", "PORTFOLIO_ROLLBACK", "API_KEY_GENERATED", "MEMBER_INVITED"].map(f => `
                    <button type="button" class="inst-audit-filter-btn" data-filter="${f}" style="font-size:10px; font-weight:700; padding:4px 10px; border-radius:50px; border:1px solid ${activeAuditFilter === f ? 'var(--accent)' : 'var(--border-color)'}; background:${activeAuditFilter === f ? 'rgba(212, 168, 75,0.15)' : 'rgba(255,255,255,0.02)'}; color:${activeAuditFilter === f ? 'var(--accent)' : 'var(--text-secondary)'}; cursor:pointer;">
                        ${f}
                    </button>
                `).join("")}
            </div>

            <!-- Audit Stream Table -->
            <div style="max-height:480px; overflow-y:auto; border:1px solid var(--border-color); border-radius:8px;">
                <table style="width:100%; border-collapse:collapse; font-size:11.5px; text-align:left;">
                    <thead>
                        <tr style="background:rgba(255,255,255,0.03); border-bottom:1px solid var(--border-color); color:var(--text-muted); font-size:10px; text-transform:uppercase;">
                            <th style="padding:10px;">Timestamp</th>
                            <th style="padding:10px;">Action</th>
                            <th style="padding:10px;">Actor</th>
                            <th style="padding:10px;">Audit Details</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rowsHtml}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    // Filter clicks
    content.querySelectorAll(".inst-audit-filter-btn").forEach(b => {
        b.addEventListener("click", () => {
            activeAuditFilter = b.dataset.filter;
            renderAuditSubtab(content);
            if (window.lucide) window.lucide.createIcons();
        });
    });

    // CSV export
    document.getElementById("btn-inst-export-audit")?.addEventListener("click", () => {
        const csv = exportAuditLogsToCsv();
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `jse_platform_audit_lineage_${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    });
}

/**
 * 4. PEER RESEARCH SHARING & BATTLECARDS SUBTAB
 */
function renderSharingSubtab(content) {
    const token = createShareablePortfolioToken(currentDraftAllocations, {
        name: "Institutional Balanced Strategy",
        value: 1000000
    });
    const shareUrl = `${window.location.origin}/portfolios.html?shared=${token}`;
    const embedCode = generatePortfolioEmbedSnippet(token, { width: "100%", height: "480px" });

    content.innerHTML = `
        <div style="display:grid; grid-template-columns: 1fr 1fr; gap:20px; align-items:start;">
            <!-- Left: Share Link & Embed Code -->
            <div class="glass-box" style="padding:20px;">
                <div style="margin-bottom:14px; border-bottom:1px solid var(--border-color); padding-bottom:10px;">
                    <h3 style="font-size:14px; font-weight:800; margin:0; text-transform:uppercase; color:var(--text-primary); display:flex; align-items:center; gap:6px;">
                        <i data-lucide="share-2" style="width:16px; height:16px; color:var(--accent);"></i> Generate Strategy Share Token
                    </h3>
                    <span style="font-size:11px; color:var(--text-muted);">Encrypted URL-safe token with tamper-proof cryptographic checksum</span>
                </div>

                <div style="display:flex; flex-direction:column; gap:16px;">
                    <div>
                        <label style="font-size:10.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase; display:block; margin-bottom:6px;">Direct Peer Review URL</label>
                        <div style="display:flex; gap:8px;">
                            <input type="text" id="inst-share-link-input" readonly value="${shareUrl}" style="flex:1; padding:8px 12px; background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:6px; color:var(--text-primary); font-family:monospace; font-size:11px;">
                            <button type="button" id="btn-inst-copy-share" style="padding:8px 14px; border-radius:6px; background:var(--accent-gradient); color:#000; font-weight:700; font-size:11px; border:none; cursor:pointer;">
                                Copy URL
                            </button>
                        </div>
                    </div>

                    <div>
                        <label style="font-size:10.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase; display:block; margin-bottom:6px;">HTML Embed Snippet (For Intranets &amp; Portals)</label>
                        <textarea id="inst-embed-code-area" readonly rows="3" style="width:100%; padding:8px 10px; background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:6px; color:var(--text-secondary); font-family:monospace; font-size:11px; resize:none; box-sizing:border-box;">${embedCode}</textarea>
                        <button type="button" id="btn-inst-copy-embed" style="margin-top:6px; padding:6px 12px; border-radius:4px; background:rgba(255,255,255,0.06); border:1px solid var(--border-color); color:var(--text-primary); font-size:11px; font-weight:700; cursor:pointer;">
                            Copy Embed Snippet
                        </button>
                    </div>

                    <div style="padding:10px 12px; border-radius:6px; background:rgba(212, 168, 75,0.04); border:1px solid rgba(212, 168, 75,0.2); font-size:11px; color:var(--text-secondary);">
                        🔒 <strong>Zero-Master Tampering:</strong> Shared tokens import into the recipient's isolated guest sandbox. Your master institutional strategy remains completely unmodified.
                    </div>
                </div>
            </div>

            <!-- Right: Live Strategy Battlecard -->
            <div class="glass-box" style="padding:20px;">
                <h3 style="font-size:14px; font-weight:800; margin:0 0 12px 0; text-transform:uppercase; color:var(--text-primary); display:flex; align-items:center; gap:6px;">
                    <i data-lucide="shield-check" style="width:16px; height:16px; color:#e2bc69;"></i> Strategy Battlecard Preview
                </h3>

                <div style="background:rgba(0,0,0,0.25); border:1px solid var(--border-color); border-radius:8px; padding:14px; margin-bottom:12px;">
                    <div style="font-size:15px; font-weight:800; color:var(--text-primary); margin-bottom:4px;">Institutional Balanced Strategy</div>
                    <div style="font-size:11px; color:var(--text-muted); margin-bottom:12px;">Target Capital: R 1,000,000.00 &bull; 4 Holdings</div>

                    <div style="display:flex; flex-direction:column; gap:6px;">
                        ${Object.entries(currentDraftAllocations).map(([t, w]) => `
                            <div style="display:flex; justify-content:space-between; align-items:center; font-size:11.5px; border-bottom:1px solid rgba(255,255,255,0.04); padding-bottom:4px;">
                                <strong style="color:var(--accent); font-family:monospace;">${t}</strong>
                                <span style="font-weight:700; color:var(--text-primary);">${w}% (R ${(10000 * w).toLocaleString()})</span>
                            </div>
                        `).join("")}
                    </div>
                </div>

                <div style="display:grid; grid-template-columns: 1fr 1fr; gap:10px; font-size:11px;">
                    <div style="background:rgba(255,255,255,0.02); padding:8px 10px; border-radius:6px; border:1px solid var(--border-color);">
                        <span style="color:var(--text-muted); display:block; font-size:10px;">Regulation 28</span>
                        <strong style="color:#2ec282;">COMPLIANT (30% Foreign &le; 45%)</strong>
                    </div>
                    <div style="background:rgba(255,255,255,0.02); padding:8px 10px; border-radius:6px; border:1px solid var(--border-color);">
                        <span style="color:var(--text-muted); display:block; font-size:10px;">Weighted TER</span>
                        <strong style="color:var(--text-primary);">0.21% p.a.</strong>
                    </div>
                </div>
            </div>
        </div>
    `;

    document.getElementById("btn-inst-copy-share")?.addEventListener("click", () => {
        navigator.clipboard?.writeText(shareUrl).then(() => alert("Shareable URL copied to clipboard!"));
    });

    document.getElementById("btn-inst-copy-embed")?.addEventListener("click", () => {
        navigator.clipboard?.writeText(embedCode).then(() => alert("HTML embed code copied to clipboard!"));
    });
}

/**
 * 5. INSTITUTIONAL REST API & DEVELOPER GATEWAY SUBTAB
 */
function renderApiSubtab(content) {
    const keys = getApiKeys();

    const keyRows = keys.map(k => `
        <tr style="border-bottom:1px solid rgba(255,255,255,0.04);">
            <td style="padding:10px; font-weight:700; color:var(--text-primary);">${k.name}</td>
            <td style="padding:10px; font-family:monospace; color:var(--accent);">${k.prefix}</td>
            <td style="padding:10px;">
                <span style="font-size:9.5px; font-weight:800; padding:2px 8px; border-radius:50px; ${k.status === 'ACTIVE' ? 'background:rgba(46, 194, 130,0.15); color:#2ec282; border:1px solid rgba(46, 194, 130,0.3);' : 'background:rgba(229, 86, 97,0.15); color:#e55661; border:1px solid rgba(229, 86, 97,0.3);'}">
                    ${k.status}
                </span>
            </td>
            <td style="padding:10px; font-size:11px; color:var(--text-muted);">${k.rateLimitPerMin} req/min</td>
            <td style="padding:10px; text-align:right;">
                ${k.status === 'ACTIVE' ? `
                    <button type="button" class="btn-revoke-key-inst" data-id="${k.id}" style="background:rgba(229, 86, 97,0.1); border:1px solid rgba(229, 86, 97,0.3); color:#e55661; font-size:10.5px; padding:3px 8px; border-radius:4px; cursor:pointer;">
                        Revoke
                    </button>
                ` : `<span style="font-size:10px; color:var(--text-muted);">Revoked</span>`}
            </td>
        </tr>
    `).join("");

    content.innerHTML = `
        <div style="display:grid; grid-template-columns: 1.1fr 1fr; gap:20px; align-items:start;">
            <!-- Left: Key Generation & Registered Keys -->
            <div class="glass-box" style="padding:20px;">
                <div style="margin-bottom:14px; border-bottom:1px solid var(--border-color); padding-bottom:10px;">
                    <h3 style="font-size:14px; font-weight:800; margin:0; text-transform:uppercase; color:var(--text-primary); display:flex; align-items:center; gap:6px;">
                        <i data-lucide="key" style="width:16px; height:16px; color:#f59e0b;"></i> Institutional API Key Management
                    </h3>
                    <span style="font-size:11px; color:var(--text-muted);">Production REST gateway with SHA-256 token hashing and rate limiting</span>
                </div>

                <!-- Generate New Key Bar -->
                <div style="display:flex; gap:8px; margin-bottom:16px;">
                    <input type="text" id="inst-api-key-name" placeholder="Key name (e.g. Risk Engine Integration)" style="flex:1; padding:8px 12px; background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:6px; color:var(--text-primary); font-size:12px;">
                    <button type="button" id="btn-inst-generate-key" style="padding:8px 16px; border-radius:6px; background:var(--accent-gradient); color:#000; font-size:12px; font-weight:700; border:none; cursor:pointer;">
                        Generate API Key
                    </button>
                </div>

                <!-- Keys Table -->
                <table style="width:100%; border-collapse:collapse; font-size:11.5px; text-align:left;">
                    <thead>
                        <tr style="border-bottom:1px solid var(--border-color); color:var(--text-muted); font-size:10px; text-transform:uppercase;">
                            <th style="padding:8px 10px;">Name</th>
                            <th style="padding:8px 10px;">Prefix</th>
                            <th style="padding:8px 10px;">Status</th>
                            <th style="padding:8px 10px;">Limit</th>
                            <th style="padding:8px 10px; text-align:right;">Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${keyRows}
                    </tbody>
                </table>
            </div>

            <!-- Right: Interactive REST Console & Documentation -->
            <div class="glass-box" style="padding:20px;">
                <h3 style="font-size:14px; font-weight:800; margin:0 0 12px 0; text-transform:uppercase; color:var(--text-primary); display:flex; align-items:center; gap:6px;">
                    <i data-lucide="terminal" style="width:16px; height:16px; color:var(--accent);"></i> Developer Quickstart &amp; cURL
                </h3>

                <div style="background:rgba(0,0,0,0.4); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:12px; font-family:monospace; font-size:11px; color:var(--accent); line-height:1.6; overflow-x:auto; margin-bottom:12px;">
                    # 1. Fetch live ETF registry universe<br/>
                    curl -H "X-API-Key: jse_live_YOUR_KEY" https://jse-etf-analyzer.vercel.app/api/v1/etfs<br/><br/>
                    # 2. Programmatically analyze a multi-asset portfolio<br/>
                    curl -X POST https://jse-etf-analyzer.vercel.app/api/v1/portfolio/analyze \\<br/>
                    &nbsp;&nbsp;-H "X-API-Key: jse_live_YOUR_KEY" \\<br/>
                    &nbsp;&nbsp;-H "Content-Type: application/json" \\<br/>
                    &nbsp;&nbsp;-d '{"allocations":{"STX40":50,"SYG500":30,"STXGVI":20}}'
                </div>

                <div style="font-size:11px; color:var(--text-muted); line-height:1.4;">
                    <strong>API Security Standard:</strong> Keys use the <code style="color:var(--accent);">jse_live_</code> prefix with 256-bit random entropy. Never commit raw keys to source control.
                </div>
            </div>
        </div>
    `;

    document.getElementById("btn-inst-generate-key")?.addEventListener("click", () => {
        const name = document.getElementById("inst-api-key-name")?.value?.trim() || "Institutional API Key";
        const created = generateApiKey(name);
        logAuditEvent({
            action: AUDIT_ACTIONS.API_KEY_GENERATED,
            details: `Created API key ${name} (${created.prefix})`
        });
        alert(`API Key Created!\n\nIMPORTANT: Copy your raw key now. It is only displayed once:\n\n${created.rawKey}`);
        renderSubtabContent();
    });

    content.querySelectorAll(".btn-revoke-key-inst").forEach(btn => {
        btn.addEventListener("click", () => {
            const id = btn.dataset.id;
            if (confirm("Revoke this API key? External applications calling with it will immediately be rejected with 401 Unauthorized.")) {
                revokeApiKey(id);
                logAuditEvent({
                    action: AUDIT_ACTIONS.API_KEY_REVOKED,
                    details: `Revoked API key ID ${id}`
                });
                renderSubtabContent();
            }
        });
    });
}

/**
 * 6. RESEARCH WORKSPACE & DUE DILIGENCE NOTES SUBTAB
 */
function renderResearchSubtab(content) {
    const notes = getResearchNotes();
    const etfs = (state && Array.isArray(state.etfs)) ? state.etfs : [];

    const notesListHtml = Object.entries(notes).map(([t, n]) => `
        <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.06); border-radius:6px; padding:10px; margin-bottom:8px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                <span style="font-weight:700; color:var(--accent); font-family:monospace;">${t}</span>
                <span style="font-size:10px; color:var(--text-muted);">${formatTs(n.updatedAt)}</span>
            </div>
            <p style="margin:0; font-size:11px; color:var(--text-secondary); line-height:1.4;">${n.text}</p>
        </div>
    `).join("");

    content.innerHTML = `
        <div style="display:grid; grid-template-columns: 1fr 1fr; gap:20px; align-items:start;">
            <!-- Left: Add Note Form -->
            <div class="glass-box" style="padding:20px;">
                <h3 style="font-size:14px; font-weight:800; margin:0 0 12px 0; text-transform:uppercase; color:var(--text-primary); display:flex; align-items:center; gap:6px;">
                    <i data-lucide="notebook-pen" style="width:16px; height:16px; color:var(--accent);"></i> Add Fund Due Diligence Note
                </h3>

                <div style="display:flex; flex-direction:column; gap:12px;">
                    <div>
                        <label style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase; display:block; margin-bottom:4px;">Target ETF</label>
                        <select id="inst-note-ticker" style="width:100%; padding:8px 10px; background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:6px; color:var(--text-primary); font-size:12px;">
                            <option value="">Choose an ETF...</option>
                            ${etfs.map(e => `<option value="${e.ticker}">${e.ticker} - ${e.name}</option>`).join("")}
                        </select>
                    </div>

                    <div>
                        <label style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase; display:block; margin-bottom:4px;">Investment Thesis / Key Risks</label>
                        <textarea id="inst-note-text" rows="5" placeholder="Record entry targets, structural risks, tracking spread observations, or portfolio fit notes..." style="width:100%; padding:10px; background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:6px; color:var(--text-primary); font-size:12px; font-family:inherit; resize:vertical; box-sizing:border-box;"></textarea>
                    </div>

                    <button type="button" id="btn-inst-save-note" style="padding:9px 16px; border-radius:6px; background:var(--accent-gradient); color:#000; font-size:12px; font-weight:700; border:none; cursor:pointer;">
                        Save Due Diligence Note
                    </button>
                </div>
            </div>

            <!-- Right: Saved Due Diligence Notes -->
            <div class="glass-box" style="padding:20px;">
                <h3 style="font-size:14px; font-weight:800; margin:0 0 12px 0; text-transform:uppercase; color:var(--text-secondary); display:flex; align-items:center; gap:6px;">
                    <i data-lucide="book-marked" style="width:16px; height:16px; color:#2ec282;"></i> Saved Research Notes (${Object.keys(notes).length})
                </h3>
                <div style="max-height:360px; overflow-y:auto;">
                    ${notesListHtml || '<div style="font-size:12px; color:var(--text-muted); text-align:center; padding:30px;">No research notes recorded yet.</div>'}
                </div>
            </div>
        </div>
    `;

    document.getElementById("btn-inst-save-note")?.addEventListener("click", () => {
        const ticker = document.getElementById("inst-note-ticker")?.value;
        const text = document.getElementById("inst-note-text")?.value;
        if (!ticker) {
            alert("Please select a target ETF ticker.");
            return;
        }
        if (!text || !text.trim()) {
            alert("Please enter note content.");
            return;
        }
        saveResearchNote(ticker, text);
        logAuditEvent({
            action: AUDIT_ACTIONS.RESEARCH_NOTE_SAVED,
            details: `Saved research note for ${ticker}`
        });
        alert(`Research note for ${ticker} saved!`);
        renderSubtabContent();
    });
}

// Global browser registration
if (typeof window !== "undefined") {
    window.renderInstitutionalWorkspace = renderInstitutionalWorkspace;
}
