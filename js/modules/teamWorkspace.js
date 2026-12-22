/**
 * js/modules/teamWorkspace.js
 * JSE ETF Intelligence Platform — Collaborative Team Workspaces & Role-Based Access Control (RBAC)
 *
 * Implements Master Architecture Phase 4 (§4):
 * - Multi-workspace model (Personal Vault, Advisory Pods, Family Office)
 * - Three-tier Role-Based Access Control (Viewer, Analyst, Admin)
 * - Permission checking matrix
 * - Member invitations, role modification, and team activity feeds
 */

import { state } from "../core/state.js";

export const ROLES = {
    VIEWER: "VIEWER",
    ANALYST: "ANALYST",
    ADMIN: "ADMIN"
};

export const PERMISSIONS = {
    // Viewer capabilities
    VIEW_DASHBOARD: [ROLES.VIEWER, ROLES.ANALYST, ROLES.ADMIN],
    VIEW_TEARSHEETS: [ROLES.VIEWER, ROLES.ANALYST, ROLES.ADMIN],
    VIEW_BACKTEST: [ROLES.VIEWER, ROLES.ANALYST, ROLES.ADMIN],
    EXPORT_REPORTS: [ROLES.VIEWER, ROLES.ANALYST, ROLES.ADMIN],

    // Analyst capabilities
    RUN_BACKTEST: [ROLES.ANALYST, ROLES.ADMIN],
    SAVE_NOTE: [ROLES.ANALYST, ROLES.ADMIN],
    SAVE_SCREEN: [ROLES.ANALYST, ROLES.ADMIN],
    DRAFT_ALLOCATION: [ROLES.ANALYST, ROLES.ADMIN],
    SIMULATE_SCENARIO: [ROLES.ANALYST, ROLES.ADMIN],

    // Admin capabilities
    PUBLISH_MASTER_VERSION: [ROLES.ADMIN],
    INVITE_MEMBER: [ROLES.ADMIN],
    UPDATE_MEMBER_ROLE: [ROLES.ADMIN],
    REMOVE_MEMBER: [ROLES.ADMIN],
    MANAGE_API_KEYS: [ROLES.ADMIN],
    CONFIGURE_WORKSPACE: [ROLES.ADMIN]
};

const WORKSPACES_STORAGE_KEY = "jse_team_workspaces";
const ACTIVE_WORKSPACE_KEY = "jse_active_workspace_id";

/**
 * Validates if a role has the required permission for an action
 * @param {string} role - VIEWER, ANALYST, or ADMIN
 * @param {string} action - Permission identifier
 * @returns {boolean}
 */
export function canUserPerformAction(role, action) {
    const allowedRoles = PERMISSIONS[action];
    if (!allowedRoles) return false;
    return allowedRoles.includes(role ? role.toUpperCase() : ROLES.VIEWER);
}

/**
 * Returns the default workspace seed
 */
function getDefaultWorkspaces() {
    return [
        {
            id: "ws_default_personal",
            name: "Primary Investment Office",
            description: "Default institutional research and portfolio sandbox",
            createdAt: "2026-01-01T00:00:00.000Z",
            ownerEmail: "chief.investment.officer@institution.co.za",
            members: [
                { id: "mem_1", email: "chief.investment.officer@institution.co.za", name: "Chief Investment Officer", role: ROLES.ADMIN, joinedAt: "2026-01-01T00:00:00.000Z" },
                { id: "mem_2", email: "lead.quant@institution.co.za", name: "Senior Quantitative Analyst", role: ROLES.ANALYST, joinedAt: "2026-01-15T00:00:00.000Z" },
                { id: "mem_3", email: "compliance.officer@institution.co.za", name: "FAIS Compliance Auditor", role: ROLES.VIEWER, joinedAt: "2026-02-01T00:00:00.000Z" }
            ],
            settings: {
                defaultCurrency: "ZAR",
                enforceReg28: true,
                requireTwoPersonSignoff: false
            }
        }
    ];
}

/**
 * Retrieves all workspaces
 * @returns {Array<Object>}
 */
export function getWorkspaces() {
    try {
        const raw = localStorage.getItem(WORKSPACES_STORAGE_KEY);
        if (!raw) {
            const defaults = getDefaultWorkspaces();
            localStorage.setItem(WORKSPACES_STORAGE_KEY, JSON.stringify(defaults));
            return defaults;
        }
        return JSON.parse(raw);
    } catch (e) {
        return getDefaultWorkspaces();
    }
}

/**
 * Saves workspaces list to localStorage
 */
function saveWorkspaces(workspaces) {
    try {
        localStorage.setItem(WORKSPACES_STORAGE_KEY, JSON.stringify(workspaces));
    } catch (e) {
        console.warn("[teamWorkspace] Failed to persist workspaces:", e);
    }
}

/**
 * Returns the active workspace
 * @returns {Object}
 */
export function getActiveWorkspace() {
    const all = getWorkspaces();
    const activeId = localStorage.getItem(ACTIVE_WORKSPACE_KEY);
    return all.find(w => w.id === activeId) || all[0] || null;
}

/**
 * Sets the active workspace
 * @param {string} workspaceId
 * @returns {Object}
 */
export function setActiveWorkspace(workspaceId) {
    const all = getWorkspaces();
    const target = all.find(w => w.id === workspaceId);
    if (!target) throw new Error(`Workspace '${workspaceId}' not found.`);
    localStorage.setItem(ACTIVE_WORKSPACE_KEY, workspaceId);
    return target;
}

/**
 * Creates a new collaborative team workspace
 * @param {string} name
 * @param {string} [ownerEmail="admin@institution.co.za"]
 * @param {string} [description=""]
 * @returns {Object}
 */
export function createWorkspace(name, ownerEmail = "admin@institution.co.za", description = "") {
    if (!name || !name.trim()) throw new Error("Workspace name is required.");
    const all = getWorkspaces();
    const newWs = {
        id: `ws_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: name.trim(),
        description: description || "Collaborative multi-asset advisory team workspace",
        createdAt: new Date().toISOString(),
        ownerEmail,
        members: [
            {
                id: `mem_${Date.now()}`,
                email: ownerEmail,
                name: ownerEmail.split("@")[0],
                role: ROLES.ADMIN,
                joinedAt: new Date().toISOString()
            }
        ],
        settings: {
            defaultCurrency: "ZAR",
            enforceReg28: true
        }
    };
    all.push(newWs);
    saveWorkspaces(all);
    setActiveWorkspace(newWs.id);
    return newWs;
}

/**
 * Invites a new member to the workspace
 * @param {string} workspaceId
 * @param {string} email
 * @param {string} [role=ROLES.ANALYST]
 * @returns {Object}
 */
export function inviteWorkspaceMember(workspaceId, email, role = ROLES.ANALYST) {
    if (!email || !email.includes("@")) throw new Error("Valid email address is required.");
    const all = getWorkspaces();
    const ws = all.find(w => w.id === workspaceId);
    if (!ws) throw new Error(`Workspace '${workspaceId}' not found.`);

    if (ws.members.some(m => m.email.toLowerCase() === email.toLowerCase())) {
        throw new Error(`User with email '${email}' is already a member of this workspace.`);
    }

    const newMember = {
        id: `mem_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
        email: email.trim().toLowerCase(),
        name: email.split("@")[0],
        role: Object.values(ROLES).includes(role.toUpperCase()) ? role.toUpperCase() : ROLES.ANALYST,
        joinedAt: new Date().toISOString()
    };

    ws.members.push(newMember);
    saveWorkspaces(all);
    return newMember;
}

/**
 * Updates a team member's role
 * @param {string} workspaceId
 * @param {string} memberId
 * @param {string} newRole
 * @returns {Object}
 */
export function updateWorkspaceMemberRole(workspaceId, memberId, newRole) {
    const roleUpper = (newRole || "").toUpperCase();
    if (!Object.values(ROLES).includes(roleUpper)) {
        throw new Error(`Invalid role '${newRole}'. Valid roles: VIEWER, ANALYST, ADMIN.`);
    }

    const all = getWorkspaces();
    const ws = all.find(w => w.id === workspaceId);
    if (!ws) throw new Error(`Workspace '${workspaceId}' not found.`);

    const member = ws.members.find(m => m.id === memberId || m.email.toLowerCase() === memberId.toLowerCase());
    if (!member) throw new Error(`Member '${memberId}' not found in workspace.`);

    member.role = roleUpper;
    saveWorkspaces(all);
    return member;
}

/**
 * Removes a member from the workspace
 * @param {string} workspaceId
 * @param {string} memberId
 * @returns {boolean}
 */
export function removeWorkspaceMember(workspaceId, memberId) {
    const all = getWorkspaces();
    const ws = all.find(w => w.id === workspaceId);
    if (!ws) throw new Error(`Workspace '${workspaceId}' not found.`);

    const initialLen = ws.members.length;
    ws.members = ws.members.filter(m => m.id !== memberId && m.email.toLowerCase() !== memberId.toLowerCase());
    if (ws.members.length === initialLen) {
        throw new Error(`Member '${memberId}' not found.`);
    }

    saveWorkspaces(all);
    return true;
}

/**
 * Opens the interactive Team Workspace & RBAC Management Modal
 */
export function openTeamWorkspaceModal() {
    const modalId = "team-workspace-modal";
    let modal = document.getElementById(modalId);
    if (modal) modal.remove();

    const workspaces = getWorkspaces();
    const activeWs = getActiveWorkspace();

    modal = document.createElement("div");
    modal.id = modalId;
    modal.className = "platform-modal-backdrop";
    modal.style.cssText = `
        position: fixed; inset: 0; background: rgba(0,0,0,0.85); z-index: 10005;
        display: flex; align-items: center; justify-content: center; padding: 20px;
        backdrop-filter: blur(8px);
    `;

    const memberRows = (activeWs?.members || []).map(m => `
        <tr style="border-bottom: 1px solid rgba(255,255,255,0.06);">
            <td style="padding: 10px; font-weight: 700; color: #fff;">${m.name}</td>
            <td style="padding: 10px; color: var(--text-secondary); font-size: 11.5px;">${m.email}</td>
            <td style="padding: 10px;">
                <span style="padding: 3px 8px; border-radius: 4px; font-size: 10.5px; font-weight: 800; background: ${m.role === ROLES.ADMIN ? 'rgba(229, 86, 97,0.15)' : (m.role === ROLES.ANALYST ? 'rgba(212, 168, 75,0.15)' : 'rgba(255,255,255,0.08)')}; color: ${m.role === ROLES.ADMIN ? '#e55661' : (m.role === ROLES.ANALYST ? '#d4a84b' : 'var(--text-muted)')};">
                    ${m.role}
                </span>
            </td>
            <td style="padding: 10px; color: var(--text-muted); font-size: 10.5px;">${new Date(m.joinedAt).toLocaleDateString()}</td>
        </tr>
    `).join("");

    modal.innerHTML = `
        <div class="glass-box" style="width: 100%; max-width: 780px; border-radius: 12px; border: 1px solid var(--border-color); background: var(--bg-card); padding: 24px; box-shadow: 0 20px 50px rgba(0,0,0,0.8);">
            <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 12px; margin-bottom: 16px;">
                <div>
                    <span style="font-size: 10px; font-weight: 800; color: var(--accent); text-transform: uppercase; letter-spacing: 0.5px;">Institutional Collaboration</span>
                    <h3 style="margin: 4px 0 0 0; font-size: 18px; font-weight: 800; color: var(--text-primary);">${activeWs?.name || 'Team Workspace'}</h3>
                </div>
                <button type="button" id="btn-close-team-modal" style="background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 20px;">✕</button>
            </div>

            <!-- Workspace Switcher & Invite -->
            <div style="display: flex; gap: 10px; margin-bottom: 20px; align-items: center;">
                <select id="select-active-ws" style="background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; padding: 8px 12px; color: var(--text-primary); font-size: 12px; outline: none;">
                    ${workspaces.map(w => `<option value="${w.id}" ${w.id === activeWs?.id ? 'selected' : ''}>${w.name} (${w.members.length} members)</option>`).join("")}
                </select>
                <div style="flex: 1; display: flex; gap: 8px;">
                    <input type="email" id="input-invite-email" placeholder="colleague@institution.co.za" style="flex: 1; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; padding: 8px 12px; color: var(--text-primary); font-size: 12px; outline: none;" />
                    <select id="select-invite-role" style="background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; padding: 8px; color: var(--text-primary); font-size: 12px; outline: none;">
                        <option value="ANALYST">Analyst</option>
                        <option value="VIEWER">Viewer</option>
                        <option value="ADMIN">Admin</option>
                    </select>
                    <button type="button" id="btn-invite-member" style="padding: 8px 14px; border-radius: 6px; background: var(--accent-gradient); color: #000; font-size: 12px; font-weight: 700; border: none; cursor: pointer;">
                        Invite Member
                    </button>
                </div>
            </div>

            <!-- Team Members Table -->
            <div style="overflow-x: auto; border: 1px solid var(--border-color); border-radius: 8px; margin-bottom: 16px;">
                <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 12px;">
                    <thead>
                        <tr style="background: rgba(255,255,255,0.03); border-bottom: 1px solid var(--border-color); color: var(--text-muted); font-size: 10.5px; text-transform: uppercase;">
                            <th style="padding: 10px;">Name</th>
                            <th style="padding: 10px;">Email</th>
                            <th style="padding: 10px;">Role</th>
                            <th style="padding: 10px;">Joined</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${memberRows}
                    </tbody>
                </table>
            </div>

            <!-- RBAC Permission Matrix Legend -->
            <div style="padding: 12px; border-radius: 6px; background: rgba(255,255,255,0.02); font-size: 10.5px; color: var(--text-muted); line-height: 1.5;">
                <strong>RBAC Legend:</strong> 
                <strong>Viewer</strong> (read-only reports/dashboards) • 
                <strong>Analyst</strong> (+ backtests, notes, allocation drafts, scenarios) • 
                <strong>Admin</strong> (+ version commits, team management, API keys).
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    modal.querySelector("#btn-close-team-modal")?.addEventListener("click", () => modal.remove());
    modal.addEventListener("click", (e) => { if (e.target === modal) modal.remove(); });

    modal.querySelector("#select-active-ws")?.addEventListener("change", (e) => {
        setActiveWorkspace(e.target.value);
        openTeamWorkspaceModal();
    });

    modal.querySelector("#btn-invite-member")?.addEventListener("click", () => {
        const email = modal.querySelector("#input-invite-email")?.value?.trim();
        const role = modal.querySelector("#select-invite-role")?.value;
        if (!email) {
            alert("Please enter a valid email address.");
            return;
        }
        try {
            inviteWorkspaceMember(activeWs.id, email, role);
            openTeamWorkspaceModal();
        } catch (err) {
            alert(err.message);
        }
    });
}

// Global browser scope binding
if (typeof window !== "undefined") {
    window.canUserPerformAction = canUserPerformAction;
    window.getWorkspaces = getWorkspaces;
    window.getActiveWorkspace = getActiveWorkspace;
    window.setActiveWorkspace = setActiveWorkspace;
    window.createWorkspace = createWorkspace;
    window.inviteWorkspaceMember = inviteWorkspaceMember;
    window.updateWorkspaceMemberRole = updateWorkspaceMemberRole;
    window.removeWorkspaceMember = removeWorkspaceMember;
    window.openTeamWorkspaceModal = openTeamWorkspaceModal;
}
